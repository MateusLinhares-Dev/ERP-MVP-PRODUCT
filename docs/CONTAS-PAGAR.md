# Contas a Pagar

## O que grava pelo servidor

| Rota | Ação | O que faz |
|---|---|---|
| `POST /api/finance/payables` | `create` | Lança uma conta pendente. Com `installments` (`count`, `day`, `firstMonth` no formato `AAAA-MM`), lança as parcelas do mesmo grupo (`grupoId`, `totalParcelas`). Dia maior que o fim do mês cai no último dia (31 → 28/02). |
| | `update` | Muda descrição, credor, categoria, empresa, conta bancária, vencimento, valor, observação e forma prevista. **Não muda a situação**: pagar é pelo ✅ Pagar e desfazer é pelo histórico (🕒). Conta paga não muda o valor. Recusa se outra tela mudou a conta (`expectedUpdate` = `_upd`). |
| | `delete` | Exclui uma ou várias (`ids`, até 200), com marca em `contasPagarDeleted`. Recusa o lote inteiro se tiver conta de pedido de compra, e recusa conta que tem pagamento (exclua o pagamento no histórico antes). |
| `POST /api/finance/payables-payment` | pagar / `reverse` | Pagamento (banco e/ou adiantamento) e exclusão de pagamento. Já existia. |
| `GET /api/finance/payables-status` | | Confere se um pagamento enviado foi gravado. |

- Permissão: `canPayables` ou `canFinance`.
- Trava por conta em `erpFinancePayableLocks/<id>`, a mesma do pagamento: editar ou excluir enquanto um pagamento está em andamento devolve "em uso".
- `operationId` evita gravar duas vezes (`erp/payableOperations`, fechado nas regras).
- Conta de pedido de compra (`CPPO_…`, ou ticket com `_purchaseOperationId`) só muda pelo Histórico de compras.
- Conta gravada no formato antigo (lista com índice) é achada pelo `id`.

## Desfazer pagamento e excluir compra paga

Ordem: **🕒 Excluir o pagamento → excluir a compra no Histórico de compras → excluir o adiantamento** (se for o caso).

- O 🕒 desfaz pagamentos no banco e com adiantamento (desde a v236). Com adiantamento, o valor volta para o adiantamento do fornecedor: volta a "Pendente", sem vínculo com a compra; uso parcial devolve o valor ao adiantamento de origem e apaga a parte dividida.
- Uso parcial cujo adiantamento terminou depois em outro pagamento de Contas a Pagar (desde a v334): o uso posterior vira uma parte (`origem: 'compensacao_cp'`), o `adtUsos` daquele pagamento ganha `parcial` com o código dela, e o valor desfeito volta livre no adiantamento. A outra conta é travada (`erpFinancePayableLocks`) durante a operação e volta em `payables` no resultado. Se o resto foi usado por uma compra fora de Contas a Pagar ou devolvido pelo fornecedor, recusa e diz onde desfazer antes.
- Pagamentos novos guardam quais adiantamentos usaram (`adtUsos`). Nos antigos, o servidor acha os adiantamentos pela marca "Compensado em CP <data>" ou pela parte dividida (`compensacao_cp`) da mesma compra e data, e só desfaz se a soma bater exatamente. Se não bater, ou se o adiantamento foi usado de novo depois, recusa sem alterar nada (`ADVANCE_REVERSAL_UNSAFE`): desfaça antes o pagamento mais recente.
- A exclusão de compra não considera mais "paga" uma conta só porque tem banco gravado (`bancoCod`), e o registro histórico de pagamentos só bloqueia se sobrar pagamento sem estorno.
- Compra com adiantamento marcado na hora do lançamento (sem pagamento depois) se exclui direto, e o adiantamento volta.
- Ainda não se desfazem pela tela: compra paga com cheque ou com crédito do fornecedor no lançamento.

## Só o servidor grava (desde a v242)

Toda conta a pagar é criada, alterada e excluída por `POST /api/finance/payables` (ou pelas APIs de pagamento e de pedido de compra). As regras do Firebase fecham `contasPagar` e `contasPagarDeleted` (`.write: false`).

As outras telas pedem ao servidor e informam a **origem** (`origem`), com o vínculo quando há. Com origem, a empresa é opcional:

| Origem | Quem pede | Vínculo |
|---|---|---|
| `folha` | Fechar folha (`fecharFolha`); vence dia 05 do mês seguinte | `folhaMes` |
| `despesas_grupo` | Despesas do grupo (`salvarDespesa`); excluir a despesa exclui a conta (`excluirDespesa`) | `despId` |
| `combustivel` | Abastecimento no posto (`salvarCombustivel`) | o abastecimento guarda `contaPagarId` |
| `tanque` | Reabastecimento do tanque (`salvarTanque`); excluir o registro exclui a conta (`excluirTanque`) | o registro guarda `contaPagarId` |
| `contrato` | Contrato à vista ou parcelado (`salvarContrato`): grava o contrato e depois pede as parcelas | `contratoId` |
| `compra_antiga` | Detalhe de compra antiga, sem pedido no servidor (`_cpAjustarCompraAntiga`) | `ticket`, `fornCod` |

- A edição (`update`) não troca origem nem vínculo.
- Excluir ticket pela Balança ou pela Ficha do fornecedor pede ao servidor a exclusão das contas do ticket (`_cpExcluirDaOrigem`).
- Se o servidor recusar (por exemplo, a conta tem pagamento), a despesa ou o registro do tanque **não** é excluído e a mensagem diz o motivo.
- Saíram do navegador:
  - a "mescla com a nuvem" que lia todas as contas antes de cada gravação (`_mesclarContasPagarComNuvem`);
  - a limpeza automática de duplicadas, que apagava contas;
  - o envio de `contasPagar`/`contasPagarDeleted` pela sincronização.
- A sincronização só **lê** contas a pagar.
- **Publicação das regras:** só depois que todos estiverem na v242 ou mais nova. Uma aba com código antigo tentaria gravar `contasPagar`: desde a v235 a gravação recusada vai para a quarentena (veja `ARCHITECTURE.md`), mas abas anteriores à v235 travariam a sincronização.

## Tela (React)

`web/modules/payables/`, ligada em `web/erp/payables.tsx` e montada em `#contas-pagar-app`.

- **Topo:** "Vencem hoje" (recolhível) e os cartões: a pagar no mês, vence hoje, atrasadas e pagas no mês. O valor pago conta o que saiu do banco mais o adiantamento compensado.
- **Calendário** (abre e fecha): dias com contas em aberto, com quantidade e total. Clicar num dia limpa os outros filtros e mostra só aquele dia.
- **Filtros:**
  - tipo: Todos, Fornecedores (compra), Despesas;
  - mês (‹ ›, ou todos os meses) e empresa;
  - em "Mais filtros": situação, categoria, forma de pagamento e valor mínimo/máximo;
  - busca sem acento e período de vencimento (o período solta o mês);
  - dias como atalho.
- **Tabela:** agrupada por dia com o total do dia; em Despesas, também por empresa, na ordem da configuração. Paginada.
- **Valor de cada linha (desde a v333):** conta em aberto mostra o que falta pagar (`valor`). Conta paga mostra o total pago (`valorPago` + `adtCompensado`), porque depois de baixas parciais o `valor` guardado é só o da última baixa. O total da lista, os totais por dia e por empresa e o filtro de valor seguem a mesma regra.
- **Ações por linha:**
  - ✏️ editar;
  - ✅ pagar e 🕒 histórico de pagamentos (veja "Pagar e desfazer pagamento" abaixo);
  - 🗑 excluir: em parcela de grupo, pergunta "só esta / esta + pendentes / todas"; parcelas com pagamento ficam.
- **Seleção e exclusão em lote:** conta de pedido de compra ou com pagamento é barrada na tela antes de ir ao servidor.
- **Lançar/editar:** lançar pode ser avulsa ou parcelada, com prévia das datas. O credor tem lista de sugestões (fornecedores de compra ou de despesa) e aceita texto livre. Ao escolher o banco, a empresa é preenchida. A edição não muda a situação e não reenvia o valor de conta paga.
- **Regras puras** em `web/modules/payables/domain/payables.ts`, testadas em `test/payables-web.test.js`. As datas das parcelas vêm da mesma regra do servidor (`server/modules/payables/domain/payable-rules.ts`).
- **Do código antigo ficou** o que a ilha usa por `window`:
  - `erpPayablesList` e `erpPayablesRequest`;
  - `erpPayablesCompanyOf` (`_cpEmpresa`) e `erpPayablesFromPurchase`;
  - `erpPayablesHygiene` (limpeza de duplicadas, que rodava a cada desenho);
  - `erpPayablesSuppliers` e `erpPayablesOnlyPurchases` (perfil que só vê compras);
  - `erpPayablesPaymentContext` (fornecedor, compra e adiantamentos da conta);
  - `erpPayablesApply` (aplica pagamento, estorno ou confirmação nas listas antigas: contas, adiantamentos, compras, extrato);
  - `erpFinanceCompanies` e `erpFinanceCompanyColor`.
- Saíram os remendos da phase3 (calendário, período, vencimentos de hoje), e a phase2 não mexe mais na aba.

### Pagar e desfazer pagamento (React, desde a v240)

- **Janela de pagamento:**
  - valor a quitar (até o saldo) e data;
  - adiantamento a abater, que começa em 0 e vai até o crédito disponível do fornecedor para essa compra (adiantamento preso a outra compra não conta e gera aviso);
  - "Débito bancário nesta operação", com a conta bancária obrigatória só se houver débito;
  - botões "Compensar adiantamento" e "✅ Confirmar pagamento".
- **Operação idempotente:** cada tentativa guarda o `operationId` por 3 minutos. Se a resposta se perder (rede ou erro 5xx), a mensagem manda usar "🔎 Verificar situação", e uma nova tentativa reaproveita a mesma operação, sem pagar duas vezes.
- **Baixa em andamento:** com `PAYMENT_IN_PROGRESS`, os botões travam pelo tempo que o servidor mandar, e "Verificar situação" consulta `GET /api/finance/payables-status`:
  - confirmado: aplica e fecha;
  - em processamento: trava;
  - pendente: libera;
  - situação divergente ou conta sumida: trava e pede revisão.
- **🕒 Histórico:** lista os pagamentos e exclui qualquer um (banco ou adiantamento), avisando o que volta.
- **Quem chama de fora, sem trocar de aba (as janelas abrem por cima de qualquer aba):**
  - o "Pagar" do Histórico de compras (`abrirBaixaCompraNoFinanceiro` → `pagarContaRapido`);
  - a Ficha do fornecedor (`erpPayablesReverse(id, índice)`).
- **Código:** regras em `web/modules/payables/domain/payment.ts` e fluxo em `web/modules/payables/application/payments.ts`, testados sem navegador (`payment-status-verification-ui`, `payment-lock-recovery`, `payables-advance-reconciliation`).



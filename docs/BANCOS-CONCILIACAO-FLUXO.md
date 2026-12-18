# Bancos, conciliação e fluxo de caixa: revisão de 11/11/2026

## Fluxo de caixa

O fluxo agora conta o dinheiro **na data em que ele saiu ou entrou**. Desde a v353 o cálculo é `yearTotals` em [web/modules/cash-flow/domain/cash-flow.ts](../web/modules/cash-flow/domain/cash-flow.ts) (antes, `_fluxoTotaisAno` em `public/legacy/app-core.js`).

| Situação | Antes | Agora |
|---|---|---|
| Conta a pagar com pagamento parcial (ex.: 300 em outubro e 700 em novembro) | Só os 700 do último pagamento entravam, em novembro; os 300 sumiam | 300 em outubro e 700 em novembro, um por pagamento do histórico |
| Conta paga, total ou em parte, com adiantamento | A parte do adiantamento contava duas vezes: quando o adiantamento foi dado e de novo na conta | Conta só o dinheiro pago no banco. O adiantamento já entrou em "Adiantamentos Forn." |
| Adiantamento compensado em parte numa compra ou conta | A parte usada mudava para o mês da compra | Fica no mês em que o adiantamento foi pago |
| Conta paga sem histórico de pagamentos (registro antigo) | — | Igual a antes: o valor entra na data de pagamento |
| Adiantamento usado em parte no fechamento da compra (v292) | A parte usada no fechamento não entrava; se o adiantamento terminava no fechamento depois de uma compensação, a compensação contava duas vezes | Entra o valor pago ao fornecedor (`valorOriginal`), no mês do adiantamento |
| Parcela de venda recebida em permuta (v353) | Entrava em "Vendas de Metais" como se fosse dinheiro | Não entra, igual ao pagamento de compra em permuta, que já não entrava nas saídas |

O cálculo é feito em uma passada só, e não mais 48 passadas por ano.

## Bancos e extrato

- **Bancos com o mesmo nome** (ex.: dois Sicredi, um de cada empresa):
  - antes, as telas que escolhem o banco pelo nome mostravam um só, e a entrada caía sempre no primeiro;
  - agora aparecem separados, por exemplo "Sicredi — B1" e "Sicredi — B2";
  - o lançamento vai para a conta escolhida.
- **Editar conta a pagar e marcar "Pago"** lança a saída na conta escolhida pelo código, e não pelo nome. O pagamento também passa a ficar no histórico da conta.
- **Extrato:**
  - mostra 25 por página, com opção de 50 ou 100;
  - o mais recente vem primeiro;
  - a busca procura em todos os lançamentos (descrição, data ou valor), e não só nos da tela;
  - o filtro de datas vale para todos os lançamentos.
- **Lançamentos automáticos:**
  - um lançamento feito pelo pagamento de uma conta a pagar aparece como "Automático", sem Editar e Excluir;
  - antes, editar ou excluir esse lançamento só mudava a tela: ele voltava ao recarregar, e a conta continuava paga;
  - para desfazer, use o Histórico de pagamentos da conta.
- **Histórico de pagamentos (🕒):**
  - cada pagamento tem o botão "Excluir", e excluir pela Ficha do fornecedor usa a mesma rotina;
  - a exclusão é feita **no servidor** (`reversePayablePayment`, no mesmo endpoint do pagamento, com `action: 'reverse'`);
  - numa única gravação: a conta volta a ficar devida, a saída sai do extrato (com marca de exclusão para as outras telas), o saldo do ticket é corrigido e as telas abertas são avisadas;
  - antes (11/11, primeira versão), a exclusão era feita na tela e, nas contas de compra (`CPPO_…`), não era gravada: o pagamento voltava depois do F5;
  - numa conta já quitada com pagamentos de 300 e de 700, excluir o de 300 deixa em aberto só os 300;
  - a operação é recusada se a conta mudou em outra tela, se o pagamento não confere, se usou adiantamento ou se o usuário não tem acesso a Contas a Pagar;
  - repetir a mesma operação não desfaz duas vezes.
- **Saldo depois de pagar uma conta:**
  - o saldo do banco atualiza na hora;
  - antes, só atualizava ao recarregar o ERP;
  - o servidor também avisa as outras telas abertas (`erp/_ts`).
- **Mudar conta "Pago" para "Pendente" na edição:**
  - se a conta tem histórico de pagamentos, o ERP abre o histórico para excluir o pagamento por lá;
  - sem histórico, pergunta se deve retirar a saída do extrato.
- **Receber conta a receber:**
  - a conta é localizada pelo código, e não pela posição na lista;
  - uma conta já recebida não é recebida de novo.
- **Adiantamento de cliente já usado em venda** não pode ser excluído. Primeiro exclua ou edite a venda.
- **Descrições de lançamentos** com caracteres especiais (`&`, `<`) são gravadas como digitadas, e não mais como código HTML.

## Dados que só o servidor grava

A sincronização da tela antiga **não grava** alguns dados, porque eles pertencem ao servidor:
- todos os adiantamentos;
- tickets de compra confirmados (`_purchaseOperationId`);
- contas de compra (`CPPO_…`) e contas ligadas a esses tickets;
- saídas de pagamento (`LB-PG-…`) e de adiantamento;
- desde a v244, todas as contas bancárias e todo o extrato (ver a seção acima).
- desde a v251, os cheques de fornecedor da aba antiga (`cheques`) e suas marcas de exclusão (ver "Cheques de fornecedor da aba antiga").
- desde a v252, os saldos de fornecedor (`saldoDevedor`, `saldos` e `saldoDevedorDeleted`; ver "Saldos de fornecedor").
- desde a v328, os pagamentos recebidos pela ficha do cliente (`clientPayments`, entradas `LB-FP-…`; ver "Venda rápida e Receber pagamento na ficha do cliente").

Qualquer botão que mude esses dados só na tela parece funcionar, mas volta ao recarregar. Foram corrigidos:

| Onde | Antes | Agora |
|---|---|---|
| Contas a Pagar → 🕒 → Excluir pagamento | Voltava depois do F5 nas contas de compra | Feito no servidor |
| Contas a Pagar → Editar conta de compra | Mudava só na tela | Avisa para usar Editar no Histórico de compras |
| Ficha do fornecedor → ➕ Lançar adiantamento | Criava só na tela, e o banco também não gravava | Abre o formulário oficial de adiantamento, já com o fornecedor |
| Ficha do fornecedor → Saldo inicial "ele te deve" | Criava adiantamento só na tela | Abre o formulário oficial de adiantamento com o valor |
| Ficha do fornecedor → Editar ou excluir adiantamento | Mudava só na tela | Usa a edição e a exclusão do servidor |
| Ficha do fornecedor → Editar compra confirmada | Mudava só na tela | Abre a edição do pedido |
| Ficha do fornecedor → Excluir compra confirmada | Apagava só o ticket e deixava a conta de compra no servidor | Usa a exclusão segura do pedido, que confere pagamentos e devolve adiantamentos |
| Impureza em compra confirmada | Mudava só na tela | Avisa para usar Editar no Histórico de compras |
| Formulário de adiantamento aberto pela Ficha | Ficava atrás da janela da Ficha | A Ficha se esconde e volta ao fechar |
| Adiantamentos → "De quem veio?" (empresa na lista) | Mostrava "definida", mas voltava depois do F5 | Ação `company` em `advance-change`: o servidor troca só a empresa (v244) |
| Ficha do fornecedor → Editar ou excluir cheque | Achava pelo número (o primeiro de mesmo número, de qualquer banco) e mudava só na tela | Vai pelo `id` e grava no servidor (v251) |
| Ficha do fornecedor → Cancelar saldo | Apagava só na tela | Ação `clear` em `supplier-balance` (v252) |

Também foi removido código sem uso: "marcar compra paga" (sem botão) e `_aplicarAdiantamentosCP` (sem chamadas).

## Contas bancárias e extrato: só o servidor grava (17/11/2026, v244)

Desde a v244 o navegador não grava mais `bancos` nem `lancBanco` (nem as marcas de exclusão `bancosDeleted`/`lancBancoDeleted`). Tudo passa pela API `POST /api/banking/ledger` (`server/modules/banking/application/bank-ledger.ts`, regras puras em `domain/bank-ledger-rules.ts`):

| Ação | O que faz | Onde na tela |
|---|---|---|
| `create-account` | Cria a conta com o próximo código `BC-NNN`. Recusa conta repetida (mesmo banco, agência, conta e empresa). | Contas bancárias → + Nova Conta |
| `update-account` | Edita a conta. O CPF/CNPJ só fica em "Conta Terceiro". Recusa se outra tela alterou antes (`expectedUpdate`). | Editar conta |
| `delete-account` | Exclui a conta e grava `bancosDeletedV2/<id>`. Bloqueia se houver lançamento no extrato ou adiantamento pendente. | Mais → Excluir conta |
| `add-entry`, `update-entry`, `delete-entry` | Lançamento manual do extrato. Editar e excluir mandam a versão que a tela viu e são recusados se o lançamento mudou. Excluir grava `lancBancoDeletedV2/<id>`. | Extrato → Novo lançamento, Editar, Excluir |
| `clear-cheques` | Compensa um ou vários cheques do controle: marca `s:'C'` e a data, e lança a saída (`LB-CHQ-…`, `source:'cheque'`) na conta ligada ao banco do cheque. | Cheques a compensar → Compensar e Depositar em lote |
| `reopen-cheque`, `delete-cheque` | Voltam o cheque para "A compensar" ou o excluem, tirando a saída do extrato. | Cheques a compensar → Reabrir, Excluir |

Regras:
- **Lançamentos automáticos não se mexem pelo extrato.** São os pagamentos (`LB-PG-`), repasses (`LB-REP-`), vendas (`LB-VD-`), recebimentos (`LB-CR-`), adiantamentos e cheques compensados. O servidor recusa e diz em qual tela desfazer; o extrato mostra "Automático".
- **Trocar o código da conta** só é aceito quando o código está repetido em outra conta (para corrigir duplicidade). Os lançamentos com o código antigo passam para o novo. Fora disso o servidor recusa, porque pagamentos e adiantamentos guardam o código.
- **Cheques:**
  - cheque de adiantamento segue a regra automática: cheque de terceiro não baixa o banco; cheque próprio baixa se o adiantamento ainda não saiu do banco;
  - cheque antigo marcado "desconta da compra" continua perguntando;
  - sem acesso a Bancos (`canBanking`), o cheque é compensado sem lançar no extrato e a tela avisa;
  - reabrir ou excluir um cheque que já saiu do banco exige acesso a Bancos;
  - cheque de adiantamento só sai pelo módulo Adiantamentos.
- O resto do controle de cheques (`chequesControle`: cadastrar e editar cheque) continua gravado pela tela.
- Saíram as ferramentas escondidas "Sincronizar adiantamentos/pagamentos com o banco" e "Zerar saldos": gravavam adiantamentos e contas a pagar pela tela, o que não funciona mais desde que esses dados passaram para o servidor.
- `bancosCorrigeEmpresa` só ajusta a exibição e não grava mais.
- **Snapshots:** a restauração é feita pelo servidor (`/api/admin/snapshots`) e continua funcionando. Saiu `_snapshotPersistirExato`, uma cópia antiga que gravava tudo pelo navegador e não era chamada por ninguém.

**Ordem de implantação** (a mesma da v242):
1. Publique o código.
2. Espere todos recarregarem (v244).
3. Só então rode `npm run deploy:rules:prod`.

Uma aba antiga que ainda grava o extrato teria esse envio recusado pelas regras novas.

## Tela "Cheques a compensar" em React (19/11/2026, v255)

A aba é React (`web/modules/cheque-control/`, ligada em `web/erp/cheque-control.tsx` no `#cheques-compensar-app`) e grava pela mesma API `banking/ledger`. Os dados continuam no legado (`CHQ_CTRL`, `chqInit` e o ouvinte do Firebase), e a tela lê tudo por `window.erpChequeControlSnapshot()`.

O que a cliente via era o resultado de três camadas: a tela antiga, a fase 2 (escondia a ajuda antiga e "Sincronizar aba antiga", acrescentava a conferência de numeração e o aviso do número no formulário) e a fase 3 ("Abate compra?", textos dos botões, totais sem os excluídos). A tela nova faz tudo isso direto, e as rotinas das fases 2 e 3, que rodavam a cada mudança na página, saíram.

Mudanças visíveis:
- **"Compensou":** abre uma janela com a data, no lugar do `prompt`. Quando o cheque abate compra e não é de adiantamento, a janela mostra dois botões ("Só marcar como compensado" ou "Compensar e descontar do banco") em vez do `confirm` de OK/Cancelar.
- **Datas no formulário e na remessa:** passaram a usar o calendário. A remessa antes era texto.
- **"Descontar carga":** chama a API de cheques de fornecedor com o `id` certo. Antes, num cheque antigo sem `id`, podia marcar outro cheque.
- **"Sincronizar aba antiga":** continua fora da tela, como já estava (a fase 2 escondia). A função `chqSincronizarAbaAntiga` ficou no legado.

Regras (iguais às de antes, agora em `domain/control.ts` e `domain/forms.ts`, testadas em `test/cheque-control-web.test.js`):
- **Desconto no banco ao compensar:** cheque próprio de adiantamento desconta; cheque de terceiro não; adiantamento que já saiu do banco não.
- **Cheque que abate compra sem adiantamento:** a tela pergunta. No depósito em lote ele não desconta de novo.
- **Excluir e reabrir:**
  - cheque de adiantamento só sai pelo adiantamento;
  - cheque que já saiu do banco exige acesso a Bancos.
- **Numeração:**
  - lacunas por banco;
  - salto acima de 250 é tratado como outro talão;
  - a lista mostra no máximo 48 linhas;
  - número repetido não salva;
  - número pulando a sequência pede confirmação só no cadastro novo.
- **Perfil secretária:** não vê totais, cartões, depósito, exportar, compensar, reabrir nem excluir.

## Saldos de fornecedor só pelo servidor (19/11/2026, v252)

O navegador não grava mais `saldoDevedor`, `saldos` nem `saldoDevedorDeleted` (regras com `.write: false`). A API é `POST /api/finance/supplier-balance` (`changeSupplierBalance` em `server/modules/purchases/application/supplier-balance.ts`). Na tela, a chamada é `_saldoFornApi`, também em `window.erpSupplierBalanceRequest`.

Um registro nesses nós pode ter dois significados:
- **Crédito do fornecedor (tem `ticket`):** é a sobra de adiantamento de uma compra antiga; o fornecedor deve. A compra oferece esse valor como "Crédito restante do fornecedor", e o servidor confere a origem (`verifyLegacyCredit`).
- **Saldo devedor registrado (sem `ticket`):** foi lançado pela Ficha ("Registrar Saldo Devedor" ou "Saldo inicial: você deve"); a empresa deve. A compra nunca conseguiu usar esse registro e mostrava "Conciliação financeira necessária".

Ações:

| Ação | Onde | O que faz |
|---|---|---|
| `clear` | Ficha → Excluir no saldo ou no crédito | Tira dos dois nós, conferindo o valor que a tela viu |
| `to-payable` | Ficha → "Levar para Contas a Pagar" (só saldo sem `ticket`) | Cria uma conta a pagar `compra_antiga` do fornecedor, com vencimento hoje, e tira o saldo na mesma gravação |

Regras:
- **Trava:** `erpFinanceAdvanceLocks/<fornecedor>`, a mesma da compra e do adiantamento.
- **Operação:** fica registrada em `erp/supplierBalanceOperations`. Exige `canFinance`.
- **Crédito com `ticket`:** não vira conta a pagar (`BALANCE_IS_CREDIT`), porque seria dívida no sentido errado.
- **Leitura:** a tela junta os dois nós, preferindo `saldoDevedor` (o que o servidor confere) e caindo em `saldos` quando o primeiro não tem valor.
- **Compra que usa o crédito:** agora grava `saldos` igual a `saldoDevedor`, mesmo quando `saldos` não existia. Antes, quem fazia essa cópia era a tela.

Problemas corrigidos junto:
- **"Registrar Saldo Devedor (R$ …)"** aparecia quando a Ficha mostrava valor a pagar e gravava essa dívida como crédito do fornecedor. Esse valor já está nas contas a pagar das compras. O botão saiu.
- **"Saldo inicial: você deve"** gravava a dívida no mesmo lugar do crédito. Agora cria uma conta a pagar `compra_antiga` do fornecedor (`Saldo inicial — <nome>`), que se paga pelo caminho normal. "Ele te deve" continua abrindo o formulário de adiantamento.
- **Totais do topo da Ficha:** contavam o saldo devedor registrado e o saldo anterior como pagamento, enquanto a coluna de saldo os somava como dívida, e o "Saldo atual" podia sair diferente da última linha. Agora os dois usam a mesma regra (`_ffEhDebito`). Quando há dívidas além das compras, o primeiro total se chama "COMPRAS E DÍVIDAS".
- **Ficha:** passa a mostrar as contas `compra_antiga` sem ticket do fornecedor (saldo inicial e saldo levado para Contas a Pagar) e os pagamentos delas. O crédito com `ticket` aparece como "Crédito do fornecedor – sobra de adiantamento da compra …".

Publicação: código primeiro; regras só quando todos estiverem na v252.

## Cheques de fornecedor da aba antiga só pelo servidor (19/11/2026, v251)

O navegador não grava mais `cheques`, `chequesPorFornDeleted` nem `chequeItensDeleted` (regras com `.write: false`). A aba antiga "Cheques" já não está no menu, mas as funções dela e a Ficha do fornecedor continuam e agora usam `POST /api/finance/supplier-cheques` (`changeSupplierCheque` em `server/modules/banking/application/supplier-cheques.ts`). Na tela, a chamada é `_chequeFornApi`, também em `window.erpSupplierChequeRequest`.

| Ação | Onde |
|---|---|
| `create` | Lançar Cheques (formulário com várias linhas) |
| `update` | Editar (aba antiga) e Editar na Ficha do fornecedor |
| `delete` | Excluir (aba antiga e Ficha) |
| `clear` / `reopen` | Dar baixa / Estornar baixa |
| `discount` | Descontado, Desfazer desconto, Descontar todos do fornecedor |
| `cancel` / `reactivate` | Cancelar / Reativar |
| `restore` | Restaurar no Log de alterações (só a Elaine) |

Regras:
- **Trava:** `erpFinanceAdvanceLocks/<fornecedor>`, a mesma da compra e do adiantamento, e `erpFinanceAdvanceLocks/__supplier_cheques__`, porque a conferência de número repetido olha todos os fornecedores.
- **Operação:** fica registrada em `erp/supplierChequeOperations`; repetir o pedido não grava duas vezes. Exige `canFinance`.
- **Número repetido no mesmo banco:** é recusado em qualquer fornecedor, fora os cancelados. A regra é a dos adiantamentos (`chequeIdentity`).
- **Cheque usado numa compra** (`_aplicadoTicket` ou situação "Quitado"):
  - não pode ser excluído nem cancelado;
  - número, banco, valor, vínculo e situação não mudam;
  - observação, bom para, empresa e finalidade podem mudar;
  - compensar e estornar continuam; o estorno volta para "Quitado" (o servidor guarda `statusAnterior`).
- **Cheques antigos sem `id`:**
  - a tela usa `CHQ_<número>_<fornecedor>`;
  - quando o número se repete, a posição na lista desempata;
  - na primeira gravação daquele fornecedor, todos ganham `id` (`CHQ_104_F001`, `CHQ_104_F001_2`).
- **Restaurar:**
  - volta com `id` novo, para que as marcas de exclusão antigas guardadas no navegador não escondam o cheque, e com `restauradoDe`;
  - só volta como "Quitado" se a compra ainda tem o cheque no recibo;
  - é recusado se o cheque já está na lista;
  - tira o fornecedor de `chequesPorFornDeleted` quando a lista dele tinha sido apagada.
- **Leitura:** a tela confia na lista `cheques` da nuvem sempre que ela vem na leitura.

Problemas corrigidos junto:
- **Ficha do fornecedor:** editar ou excluir cheque achava pelo número e só mudava na tela; excluir não deixava marca, então o cheque podia voltar. O cheque usado em compra aparecia como "Pendente" no formulário, e salvar trocava a situação sem querer. Agora mostra "Quitado (usado em compra)".
- **Estornar a baixa de cheque usado em compra** deixava o cheque "Pendente", disponível para outra compra. Agora volta para "Quitado".
- **Lista da aba antiga:** quebrava quando algum cheque não tinha "bom para" e ordenava a data como texto (pelo dia). Agora ordena pela data.
- **Saiu** `salvarCheque()`, formulário de um cheque só que nenhuma tela abria.

Publicação: código primeiro; regras só quando todos estiverem na v251.

## Notinha mostra o valor total do adiantamento (19/11/2026, v253)

A cliente escrevia nas observações "descontado adiantamento de 9.999,48, ficando saldo devedor de 258,53". A notinha mostrava o abatido e o que sobrou, mas não o valor total do adiantamento. O resumo "Situação financeira do pedido" agora mostra:
- **Valor total do adiantamento** (ou "dos adiantamentos usados", ou "dos adiantamentos e cheques usados"): soma do `valorOriginal` do recibo da compra;
- **Já usado em compras anteriores:** quando parte do adiantamento já tinha sido usada antes (`valorOriginal − valorAplicado − valorPendente`), para os números fecharem;
- depois, como antes: abatido no fechamento, pagamentos posteriores, saldo a pagar e saldo devedor do fornecedor.

A coluna do detalhe passou a se chamar "Valor total do adiantamento". Compras antigas sem recibo usam o `valorOriginal` do próprio adiantamento.

## Agenda de entregas em React; busca de nome com Enter escolhe o nome digitado (18/12/2026, v356)

A Agenda é usada todo dia: 373 agendamentos na cópia da produção de 18/12 (132 em dezembro), 371 de fornecedor e 2 de cliente. A tela era montada pelo `public/legacy/app-agenda.js` e remendada pelo `public/modules/phase1/phase1-agenda.js` (serviços, cadastro rápido de cliente, forma de pagamento, WhatsApp guardado).

**O que mudou para quem usa:**
- O visual e os botões são os mesmos: modo do WhatsApp, quadros do dia, linha do tempo de 30 em 30 minutos (06:00 a 18:30), semana, calendário do mês e a janela de detalhes com WHATS, CHEGOU, CANCELAR/VOLTAR e DELETAR.
- "Agendar entrega" abre numa janela, com o dia e o horário do clique já preenchidos e começando em Fornecedor.
- A busca de nome filtra sem acento e aceita as setas, Enter e Esc. O Esc fecha só a lista de nomes; o segundo Esc fecha a janela.
- Ao clicar num dia do calendário, a linha do tempo mostra esse dia.

**Defeito corrigido na nova busca (achado no teste, antes de publicar):** quando o texto digitado ficava igual a um cadastro, a lista voltava a mostrar todos os nomes e o Enter escolhia o primeiro da lista inteira. Agora a lista é sempre filtrada e o nome igual ao digitado vem primeiro (`nameMatches`).

**Gravação (as mesmas regras de antes):**
- Novo agendamento e repetição entram em `erp/agendaEntregas` pela sincronia por chave (`_syncAgenda.novoId()`), com uma gravação para todas as repetições.
- A situação é gravada campo a campo (`agendaStatus`, sem mudança).
- O WhatsApp digitado também é gravado campo a campo (`agendaEntregas/<id>/whats`). Antes ia no lote do `saveDB`. Se a nuvem recusar, a tela volta o número e avisa.
- A exclusão pergunta uma vez só, na janela de detalhes. Antes, a pergunta ficava dentro do `agendaExcluir`.
- Serviços continuam em `/api/agenda/services`. Clientes de quem não tem a permissão "Clientes" continuam vindo de `/api/master-data/customers`, e o cadastro rápido continua em `erpCustomerRequest` com `source: 'agenda'`.

**Código:**
- Regras: [web/modules/agenda/domain/agenda.ts](../web/modules/agenda/domain/agenda.ts).
- Linha do tempo e calendário: `ui/AgendaBoard.tsx`.
- Janelas e tela: `ui/Agenda.tsx`, ligada em `web/erp/agenda.tsx`.
- O `app-agenda.js` ficou só com a gravação (`agendaCriar`, `agendaStatus`, `agendaExcluir`, `agendaGuardarWhats`) e a ponte `erpAgendaBridge`. `agendaRender` chama `erpAgendaView`.
- Saíram `public/modules/phase1/phase1-agenda.js` e `.css`.

Testes:
- `test/agenda-web.test.js`, `test/agenda-status.test.js` e `test/agenda-timeline-scroll.test.js`;
- ajustes em `agenda-quick-customer`, `agenda-searchable-select`, `erp-critical-integrations`, `catalog-sync-and-help-publication`, `help-article-edit-and-agenda-services`, `phase1-requirements` e `supplier-ledger-permissions`.

Na tela, com a cópia da produção de 18/12 e dois computadores (a segunda pessoa sem a permissão "Clientes"), passaram 27 verificações:
- agendar com serviço, pagamento e situação;
- o outro computador vê sem F5, e a rolagem não mexe;
- WhatsApp pede o número, guarda e não pergunta de novo;
- CHEGOU;
- cadastro rápido de cliente;
- serviço novo e excluído;
- repetição semanal por um mês (5 entregas);
- excluir com cancelar e confirmar, e a exclusão chega no outro computador;
- modo WhatsApp Web;
- F5 mantém tudo.

Na varredura de cliques de todas as abas, nenhum problema.

## Conciliação: o quadradinho abre a movimentação marcada; parcial sem mudança não é regravada (18/12/2026, v355)

**Queixa (18/12, 10h23):** "a tarifa eu já lancei, daí não sai dali e não aparece no extrato". Era a conciliação do Sicredi (BC-001, as 269 movimentações importadas em 17/12).

**O que aconteceu, pelos registros da produção:**
- A tela abre na primeira movimentação em aberto da lista. Aqui era o PIX de R$ 75.400,00 de 30/11 (RZ METAIS), que estava "Parcial" desde 17/12, ligado por engano a dois lançamentos do CRIZAN.
- Na lista, o quadradinho de cada linha só serve para o lote ("Conciliar correspondências exatas em lote"). Marcar o quadradinho da tarifa de R$ 1,55 de 25/11 não abria a tarifa: o painel da direita continuava no RZ METAIS.
- Numa movimentação parcial, o painel já vem com os lançamentos antigos marcados e com o botão "Conciliar seleção" ligado. Às 10h21 o clique regravou a mesma ligação parcial do RZ METAIS. O mesmo aconteceu três vezes em 17/12 (9h51, 9h53 e 9h59).
- A tarifa nunca foi conciliada nem lançada: `bankReconciliationExpenses` está vazio e não existe saída de tarifa no extrato do Sicredi.

**Correções:**
- Marcar o quadradinho de uma linha também abre essa movimentação no painel. Ela continua marcada para o lote.
- Movimentação parcial sem mudança: "Conciliar seleção" fica desligado, com o aviso "Já conciliada em parte com os lançamentos marcados. Marque mais lançamentos para completar o valor ou use "Mais ações" → "Desfazer parcial"". O botão liga ao marcar outro lançamento, mudar um valor ou digitar ajuste.
- Movimentação parcial não mostra "Lançar despesa", que o servidor sempre recusa nesse caso. O painel diz para desfazer a parcial antes.

**Dados da produção que o escritório precisa acertar (sem mudança de código):**
- **RZ METAIS, R$ 75.400,00, 30/11 (Sicredi):** desfazer a parcial e conciliar com "Adiantamento: GAUCHO", 30/11, R$ 75.400,00 (`LB-1796121800092-ab2920b5`).
- **Entrada de R$ 800.000,00 no extrato do Itaú (BC-003):** "RECEBIMENTO PIX-PIX_CRED … COPPER MATRIZ", 30/11, `LBR-1ca89906b1989dca60f2632023`. Foi criada em 17/12 às 9h21 por "Registrar movimento no ERP", com o arquivo do Sicredi importado no Itaú. O dinheiro entrou no Sicredi. Excluir pelo extrato do Itaú e, na conciliação do Sicredi, ligar a linha ao recebimento da venda.
- **Conta a pagar pendente de R$ 1,55 no Itaú:** "TARIFA … ZINCO SUL", `CPR-f03105abdb76e2b7ae92fa290c`, criada por "Criar título financeiro" pelo mesmo arquivo. Excluir em Contas a Pagar e lançar a tarifa de 30/11 pelo "Lançar despesa" na conciliação do Sicredi.

Teste: `test/reconciliation-reopen-ui.test.js`. Na tela, com a cópia da produção de 18/12 (13 verificações):
- abre no RZ METAIS com o botão desligado;
- clicar no botão desligado não grava;
- marcar a tarifa abre a tarifa;
- "Lançar despesa" cria a conta paga de R$ 1,55 em "Tarifa bancária" e a saída de 25/11 no Sicredi, concilia, e a tarifa aparece no extrato do Sicredi;
- o RZ METAIS não é regravado.

## Preços de fornecedores em React; preço da compra não se perde entre computadores e a edição da compra atualiza a tabela (18/12/2026, v354)

A tabela de preços de cada fornecedor (`erp/precosForn/<código>`) é atualizada pela compra e pela aba "Preços Forn.". Em dezembro foi o nó mais gravado pelo navegador (1.107 gravações no `erpAudit`). Na cópia da produção de 17/12 há 1.539 pares fornecedor/material com preço. Em 25 deles a tabela tem data anterior à última compra do material e mostra outro preço.

**Defeitos corrigidos:**
- **Editar a compra não mudava a tabela.** Isso valia também antes da v342. São 12 dos 25 pares. Exemplo: na T4218 (F618, 16/12), a edição passou o COBRE MISTO para 60, mas a tabela ainda mostra 67, de 20/11. Agora a edição grava os preços como o lançamento.
- **Compra inteira sem preço na tabela.** Exemplos: T2258 (F324, 02/12, 13 materiais, a tabela ficou toda em 17/11), T3030, T2116, T2327.
  - A tabela do fornecedor era gravada inteira pelo salvamento geral.
  - Um computador com a aba "Preços Forn." aberta e o cursor num campo adia a recarga. Ao mudar outro material do mesmo fornecedor, ele gravava a tabela velha por cima e apagava o preço que a compra do outro computador tinha acabado de gravar.
  - A recarga completa também trocava a tabela local pela da nuvem e podia perder uma mudança ainda não enviada.
  - No simulador com dois computadores, a v352 falhou nesse caso. A v354 passou nas 9 verificações.
- **Mudança de preço na tela e na compra agora vai só pela tabela daquele fornecedor, numa transação** (`_precoFornTransacao`, `erp/precosForn/<código>`). Ela relê a tabela da nuvem, muda só o material pedido e avisa os outros computadores. O salvamento geral não grava mais `precosForn`. A recarga troca a tabela inteira de cada fornecedor pela da nuvem (`_fbPrecosFornDaNuvem`).
- **Compra com data anterior não troca preço mais novo.** Com a edição atualizando a tabela, editar uma compra de 20/11 trocaria um preço digitado em 16/12. Agora o material só muda se a data da compra for igual ou posterior à data que está na tabela. A data gravada continua a data da compra, como antes.
- **Falha na gravação da tabela avisa.** A compra fica salva e aparece o aviso: "A compra foi salva, mas a tabela de preços do fornecedor não foi atualizada: … Confira os preços na aba Preços Forn.". Antes, a falha passava sem aviso.
- **Renomear material na tabela** (por exemplo MEDALHA → GRANA GROSSA) também grava por transação, fornecedor por fornecedor.

**Dados da produção:** não corrigi pela nuvem. Depois da publicação, a próxima compra de cada material, ou a edição e o novo salvamento da compra, deixa a tabela certa. Na T4218, abrir "Editar" e salvar já põe o COBRE MISTO em 60.

**Migração:** a aba "Preços Forn." passou para React ([web/modules/supplier-prices/](../web/modules/supplier-prices/), ligada em [web/erp/supplier-prices.tsx](../web/erp/supplier-prices.tsx)), na mesma aparência de antes:
- busca de fornecedor e de material;
- edição na linha, com Enter e setas;
- caixa "EDITANDO linha X de Y";
- WhatsApp, WhatsApp para um número, impressão e imagem.

Saíram do legado `renderPrecosFornTab` (virou chamada da tela nova), `salvarPrecoForn`, `salvarPrecoFornInline`, `getPrecosFornMsg` e as funções de compartilhar e imprimir. Também saíram `public/modules/pricing/purchase-price-table.js` e `.css`. A aba de preços de cliente continua no legado. `precosCli` está vazio na produção e continua no salvamento geral.

**Também nesta versão (segurança do repositório):** `scripts/dev-business-data.json`, `scripts/dev-users.json` e `test/supplier-pix-canonical.test.js` passaram a ter só dados fictícios. Antes tinham CPF, conta e nome reais de funcionários, sócios e fornecedor. Nenhum CPF ou CNPJ deles confere com a produção. Atualizei as bibliotecas `websocket-driver`, `zod`, `fast-xml-parser`, `gaxios`, `semver` e `@tootallnate/once` (`npm audit`: de 13 para 10 avisos, sem o crítico).

Testes: `test/supplier-prices.test.js` (novo, 9 testes, inclusive a transação que mantém o preço gravado por outro computador). Foram ajustados `test/regressions-v30.test.js`, `test/price-table-order-and-tabs.test.js` e `test/client-transactions-sdk.test.js`, e saiu `test/purchase-price-table.test.js`. Na tela, com a cópia da produção, 25 verificações de uso (busca, edição, Enter e setas, preço inválido, compartilhar, imprimir e edição de compra) e 9 com dois computadores.

## Fluxo de caixa em React; parcela de venda em permuta não conta como dinheiro (17/12/2026, v353)

**Defeito corrigido:** a parcela de venda recebida em permuta (troca por mercadoria, `forma: 'Permuta'`) entrava em "Vendas de Metais" como dinheiro recebido. O pagamento de compra em permuta já ficava fora das saídas, porque não sai dinheiro, então o Fluxo inflava as entradas. Na produção há uma parcela assim: V0019, R$ 13.612,50, 27/11/2026. Em 2026:
- Vendas de Metais de novembro: de R$ 825.835,11 para R$ 812.222,61;
- Total Entradas: de R$ 2.354.112,92 para R$ 2.340.500,42;
- Resultado: de R$ -25.056.888,47 para R$ -25.070.500,97.

O dinheiro de verdade da venda (PIX, depósito, dinheiro) continua entrando normalmente.

**Migração:** a aba Fluxo de Caixa passou para React ([web/modules/cash-flow/](../web/modules/cash-flow/), ligada em [web/erp/cash-flow.tsx](../web/erp/cash-flow.tsx)). O cálculo saiu do `app-core.js` (`_fluxoTotaisAno`) e foi para `domain/cash-flow.ts`. O código antigo só entrega os dados (`window.erpCashFlowBridge`) e chama a tela nova pelo mesmo nome de antes (`renderFluxo`), que as gravações de compra, conta, venda e adiantamento já chamam.

Conferência com a cópia da produção de 17/12, versão antiga e nova lado a lado, em 2025, 2026 e 2027: todas as linhas, colunas e quadros iguais, menos as 8 células que mudam por causa da permuta (as três listadas acima, nas colunas de novembro e do total).

**O que mudou na tela:**
- **Ano:** a tela guarda o ano escolhido. Se outro computador lança algo com a aba aberta, ela se atualiza sozinha e continua no ano escolhido. Ano digitado pela metade ("20") mostra o ano atual em vez de uma tela zerada.
- **Atualizar:** continua relendo os dados e o repasse a fornecedores.

Testes: `test/cash-flow-web.test.js` (novo), `test/cash-flow.test.js` e `test/payable-barter-payment.test.js` (refeitos sobre `cash-flow.ts`), `test/year-turnover-defaults.test.js` (ano atual vem da ponte). Na tela: 13 verificações de uso, inclusive lançamento de outro computador e repasse.

## Frota: troca de placa, placa excluída e cadastrada de novo, Editar pela ficha aberta (17/12/2026, v352)

Na Frota, a chave do veículo na nuvem é a própria placa ("Placa / ID"). Nas outras listas a chave é um código gerado pelo sistema. Com uma cópia da produção de 17/12, no simulador com um e com dois computadores, a versão v351 falhou em 11 de 18 verificações. A v352 passou em todas.

**Defeitos corrigidos:**
- **Trocar a placa em "Editar":** a placa antiga continuava gravada na nuvem. Depois do F5 (ou no outro computador) o veículo aparecia duas vezes. A manutenção lançada ficava na placa antiga, e a ficha da placa nova vinha vazia. Os anexos (CRLV, fotos) ficam guardados pela placa e não abriam mais. Agora a troca apaga a placa antiga, leva as manutenções para a placa nova e o veículo continua achando os anexos onde foram guardados (`docsKey`).
- **Placa repetida:** "Editar" aceitava a placa de outro veículo, por exemplo "mbk7702" com "MBK7702" já cadastrado, e criava um segundo veículo. Agora recusa, como o cadastro novo já fazia.
- **Excluir e cadastrar de novo com a mesma placa:** o computador que excluiu escondia o veículo recadastrado, até no outro dia. Na gravação seguinte, apagava o veículo da nuvem para todo mundo. Agora o veículo cadastrado depois da exclusão aparece e continua gravado. Só a cópia antiga do excluído continua escondida.
- **"Editar" e "Docs/Fotos" da ficha do veículo:** os botões guardavam a posição do veículo na lista. Com a ficha aberta, se outro computador cadastrasse um veículo, a lista mudava de ordem e o "Editar" abria e gravava outro veículo (no teste, RYB0C21 no lugar de RYG5G50). Agora os botões da lista e da ficha procuram o veículo pela placa, e a manutenção pelo código dela.
- **Placa com barra, ponto, #, $, [ ou ]:** a nuvem não aceita esses caracteres na chave. "GARRA/01" virava um veículo vazio. Agora o cadastro e a edição recusam e explicam (use traço, por exemplo GARRA-01).

**Sem defeito na produção hoje:** são 14 veículos e 16 manutenções, nenhuma placa repetida, nenhum veículo trocou de placa e toda manutenção aponta para um veículo que existe. Em 17/12 a Elaine lançou 4 manutenções e apagou 1 sem problema.

**Observação técnica (sem mudança de comportamento):** a lista de excluídos das listas gravadas pelo navegador (`frotaDeletedV2`, `manutencaoDeletedV2`, `valesDeletedV2` etc.) não está na política de nós do navegador (`rtdb-collection-policy.json`). Por isso nunca chega à nuvem. A exclusão vale pela chave apagada (`null`) e pela recarga dos outros computadores, que é o que funciona hoje. Não mexi nisso: publicar essas listas faria cada computador esconder para sempre o que outro excluiu, e mudaria o comportamento de vales, ponto, EPI e almoxarifado.

Testes: `test/fleet-plate-sync.test.js` (novo, 8 testes). `test/cash-flow.test.js` e `test/server-owned-sync-deletions.test.js` passaram a achar a função de sincronia sem depender da lista de parâmetros. Na tela: 12 verificações com um computador e 18 com dois, e a varredura de cliques em todas as abas sem problema.

## Ficha do cliente em React; ficha aberta mostra o que outro computador lançou (17/12/2026, v351)

**Defeito corrigido (ficha aberta parada):** a aba Ficha do cliente não estava na lista de redesenho da v350 (`_FB_RENDER_ABA`). O redesenho que ela tinha (`_fcRedesenharSeAberta`) só roda quando o sistema abre.
- Com dois computadores (cópia da produção de 17/12), A recebeu R$ 123,45 de um cliente pelo servidor. B estava com a ficha desse cliente aberta.
- O pagamento chegou à memória de B, mas a tela continuou em R$ 1.257.210,00 até trocar de aba. Quem estava atendendo o cliente via o saldo velho.
- Agora a aba está na lista e redesenha a subaba aberta: Extrato, Resumo ou Adiant/Cheques. No mesmo teste, a ficha de B passou sozinha para R$ 1.257.086,55.
- O aviso de permuta não pisca mais a cada redesenho: o texto antigo fica até chegar a resposta nova.

**Migração:** a aba Ficha do cliente passou para React ([web/modules/customer-ledger/](../web/modules/customer-ledger/)). O cálculo do extrato saiu do `app-core.js` (`_fcMovimentos`, `_fcTotais`, lista de clientes) e foi para `domain/statement.ts`. O código antigo só guarda o cliente escolhido (`_fcCliente`) e chama a tela nova pelos mesmos nomes de antes (`renderFichaCliente`, `fcSelecionarCliente`, `fcRenderResumo`). A janela da ficha aberta pela tela Clientes não mudou.

Conferência com a cópia da produção de 17/12, versão antiga e nova lado a lado:
- 36 clientes, 91 linhas de extrato, os quatro quadros, a situação, os botões de cada linha, o resumo de 23 clientes e o total geral: **nenhuma diferença**;
- adiantamento, cheque, cheque devolvido, saldo anterior ao sistema e nomes em duas grafias não aparecem na produção hoje; ficaram cobertos pelos testes antigos, refeitos sobre o cálculo novo.

**O que mudou na tela:**
- **Período, PDF e WhatsApp:** antes, a faixa "De / Até / PDF / WhatsApp" só aparecia na aba se alguém tivesse aberto a ficha pela tela Clientes antes. O filtro escondia linhas uma vez só: qualquer redesenho mostrava tudo de novo com as datas ainda preenchidas, e o PDF saía com tudo. Linhas com data no formato aaaa-mm-dd sumiam sempre. Agora a faixa fica sempre na ficha, o período continua aplicado depois de redesenhar e, com "De", a primeira linha é "Saldo anterior a dd/mm/aaaa", como na Ficha do fornecedor. O PDF sai com as linhas da tela, o saldo anterior e a situação.
- **Busca de movimentação e filtro por tipo:** são da própria tela. Continuam aplicados depois de um pagamento ou de um redesenho.
- **Datas:** todas aparecem como dd/mm/aaaa.
- **Quitar saldo:** continua fora da aba, como já era.

Testes: `test/customer-statement-web.test.js` (novo), `test/client-ficha-tab.test.js` e `test/customer-name-variants.test.js` (refeitos sobre `statement.ts`), `test/sync-open-tab-refresh.test.js` (Ficha do cliente na lista de redesenho). Na tela: 34 verificações de uso e 8 com dois computadores.

## Notinha não chama adiantamento novo de "saldo devedor anterior"; Ficha do fornecedor por período começa do saldo anterior (17/12/2026, v350)

**Queixa da cliente (KUKA, F104, T4247 de 16/12):** a notinha mostrava "Saldo devedor anterior descontado R$ 69.016,25 · Sobra das compras anteriores". Ela disse que o fornecedor não ficou devendo nada: a carga anterior (T3759, 14/12) fechou com R$ 42.503,75 a pagar para ele. O saldo a pagar, R$ 289.298,65, estava certo, e ela confirmou.

Leitura da produção (17/12, autorizada), igual à planilha dela:
- T3759: R$ 405.446,05 − R$ 362.942,30 em adiantamentos = R$ 42.503,75 em aberto. Esses R$ 42.503,75 foram pagos em 17/12 com parte do PIX de R$ 51.520,00 de 15/12.
- T4247: R$ 451.677,90 − (R$ 9.016,25 que sobraram desse PIX + R$ 60.000,00 de 15/12 + R$ 58.500,00 + R$ 16.863,00 + R$ 18.000,00) = R$ 289.298,65.
- Na planilha: (R$ 451.677,90 + R$ 42.503,75) − R$ 204.883,00 = R$ 289.298,65. É a mesma conta.

**Defeito:** os R$ 69.016,25 são dois adiantamentos dados depois da carga anterior. Não sobraram de compra nenhuma. A regra combinada na v263 é que adiantamento dado depois da notinha anterior aparece como adiantamento novo, com o valor total. Dois pontos de `order-print.ts` fugiam dela:
- **Data de corte** (`carriedCutoff`): contava o dia em que a T3759 recebeu compensação (15/12), mesmo que ela tenha continuado em aberto. Os R$ 60.000,00 de 15/12 viraram "sobra". Agora o dia de uma compensação só conta se a compra anterior ficou quitada nela, isto é, se todas as contas dela estão pagas e não houve pagamento depois.
- **Adiantamento usado em outra compra** (`advanceUsesElsewhere`): qualquer uso em outra compra transformava o resto em "sobra". Agora isso só vale quando o adiantamento já existia na data da outra compra (sobrou dela). Se ele foi dado depois e pagou o resto de uma compra mais antiga, é adiantamento novo. A tabela mostra o valor total e diz para onde foi o resto ("— R$ 42.503,75 foi para T3759"), e o resumo ganha a linha "Usado em outras compras".

A T4247 agora sai assim: "Valor total dos adiantamentos usados R$ 204.883,00", "Usado em outras compras R$ 42.503,75", "Total pago / abatido R$ 162.379,25", "Saldo a pagar R$ 289.298,65". Na tabela, os cinco adiantamentos aparecem com data, e o de 15/12 mostra R$ 51.520,00 com R$ 9.016,25 aplicados.

Conferência com as 431 notinhas da produção: mudam 31, todas no mesmo caso (adiantamento dado depois de uma carga, contado como sobra). Em todas, "Total pago" e "Saldo a pagar" continuam iguais. Os casos da v263 a v266 (Ismael, Sergio T715, T750, CICLO) continuam iguais.

**Ficha do fornecedor com período (defeito):** com "De" e "Até" preenchidos, o "Saldo Acum." começava do zero e o "SALDO ATUAL" mostrava só o que aconteceu no período. No KUKA, de 13/12 a 17/12, aparecia R$ 319.767,95 a pagar, e o certo é R$ 289.298,65. A diferença é o adiantamento de 11/12, que ficou fora do período. A versão antiga fazia igual, e a migração da v344 copiou. Agora:
- a primeira linha é "Saldo anterior a dd/mm/aaaa", com tudo o que aconteceu antes do período; no KUKA, a 13/12, o fornecedor devia R$ 30.469,30, o "devedor" da planilha;
- o saldo acumulado começa dele, e o do fim bate com a ficha inteira;
- com "Até" preenchido, o quadro diz "SALDO EM dd/mm/aaaa".

**Não muda (pedido novo, não é defeito):** montar a notinha como a planilha, somando o saldo da carga anterior ao total da carga nova e descontando todos os adiantamentos desde então. A Ficha do fornecedor com período já mostra essa conta, linha por linha. Digitar à mão o "devedor anterior" também não entrou: o valor sai dos lançamentos, e um número digitado deixaria a notinha diferente das contas.

Testes: `test/purchase-order-print.test.js` (caso KUKA, adiantamento que pagou compras anteriores e posteriores, compra anterior que continuou em aberto) e `test/supplier-ledger-web.test.js` (saldo anterior ao período).

## Custo da Casa não some com o salvamento de outro computador; aba aberta se atualiza sozinha (17/12/2026, v350)

**Defeito corrigido (perda de dado no Custo da Casa):** quando outro computador grava, a mesclagem que roda sem F5 não lia o Custo da Casa (`custosCasa`). Mesmo assim, ela registrava o valor da nuvem como "já confirmado".
- Com dois computadores abertos, A lança uma conta da casa e grava; o mês vai inteiro para o Firebase.
- Em B, a memória continua sem o lançamento, e a base de comparação já tem o lançamento. A cópia velha de B parece "alterada".
- No próximo salvamento de B, de qualquer coisa (vale, compra, frota), B manda o mês velho e apaga o lançamento de A do Firebase.
- Provado com dois computadores (cópia da produção de 17/12): o lançamento de A sumiu do Firebase depois que B salvou uma alteração na frota.
- O mesmo acontecia com os veículos de fornecedor (`fornVeiculos`, usados em 3 fornecedores) e, sem dados na produção hoje, com veículos pessoais, manutenções deles e o limite da viagem.
- Na produção o Custo da Casa tem só novembro (34 lançamentos). Não há histórico desses lançamentos, então não dá para saber se algum já sumiu.

**Agora** (`firebase-sync.js`, `_fbMesclarSemDonoNoServidor`, chamada antes de registrar a base):
- Cada mês do Custo da Casa e cada fornecedor dos veículos recebe o valor da nuvem quando este computador não tem edição pendente nele.
- Edição deste computador que ainda não foi confirmada continua valendo, como já era nos preços de fornecedor e de cliente.
- Mês criado aqui e ainda não enviado fica. Mês apagado na nuvem sai.
- Veículos pessoais, manutenções e limite da viagem seguem a mesma regra.

**Defeito corrigido (aba aberta parada):** quando outro computador grava, o sistema mescla os dados e redesenha a aba aberta por uma lista de abas. Essa lista tinha nomes errados e faltavam abas.
- "Caminhões" estava como `frota` e "Contas bancárias" como `bancos`. Os ids das abas são `caminhoes` e `contas_banco`.
- Não estavam na lista: Almoxarifado, Despesas do grupo, Preços de fornecedores, Preços de clientes, Contratos, Ponto, Combustível, Coordenação, Cheques a compensar e Clientes.
- Nessas abas o dado novo chegava à memória, mas a tela só mudava ao trocar de aba ou apertar F5. Quem olhava a tela via o número velho: veículo, item do almoxarifado, despesa ou preço.
- Testado com dois computadores na versão anterior (v346): Caminhões, Almoxarifado, Despesas do grupo e Preços de fornecedores não se atualizaram.

**Agora** (`firebase-sync.js`, `_FB_RENDER_ABA`):
- A lista usa os ids certos e tem as abas que faltavam.
- Almoxarifado e Coordenação redesenham só as listas da subaba aberta. Não trocam de subaba e não refazem a lista de participantes da reunião nem o funcionário da advertência que está sendo preenchida.
- Em Bags, o que estava digitado em "Devolver pra" e "Qtd" continua no campo.
- O redesenho continua parado enquanto há uma janela aberta ou um campo com o cursor.

**Defeito corrigido junto (Almoxarifado):** abrir a subaba "Por funcionário" apagava o "Responsável" já escolhido no formulário de movimentação. `_alxPopFuncSel` refazia a lista antes de guardar a escolha. Agora guarda antes.

A aba Fiscal não tem dados na produção e ficou de fora. A Ficha do cliente também ficou de fora nesta versão e foi corrigida na v351.

Testes novos: `test/sync-open-tab-refresh.test.js` (reprova aba da lista que não existe na tela e função que não existe no sistema) e `test/sync-merge-unowned-nodes.test.js` (Custo da Casa, veículos e limite da viagem).

## Agenda de entregas entende "Confirmado" e "Concluído" (17/12/2026, v349)

**Defeito corrigido:** o cadastro "Agendar entrega" oferece cinco situações (STATUS): Agendado, Confirmado, Chegou, Concluído e Cancelado. A tela só entendia Agendado, Chegou e Cancelado.
- Entrega "Confirmado": a linha do tempo mostrava sem selo. O detalhe tinha só "VOLTAR" e "DELETAR", sem "CHEGOU" nem "CANCELAR". O total "Aguardando" não contava a entrega.
- Entrega "Concluído": aparecia com o selo "🕐 Agendado", e o total "Chegaram" não contava a entrega.
- Testado na versão anterior com o mesmo roteiro: as falhas acima apareceram.
- Na produção de 17/12 ainda não há nenhuma entrega nessas duas situações (347 Agendado e 26 Chegou). Nada a corrigir nos dados.

**Agora** (`app-agenda.js`, `_AGD_SITUACOES`, `_agdSituacao` e `_agdChip`):
- "Confirmado" conta como aguardando, tem o selo "☑ Confirmado" (azul) e os botões "Chegou" e "Cancelar".
- "Concluído" conta como chegou, tem o selo "✔ Concluído" (verde) e o botão "Voltar".
- A tabela, a linha do tempo, o calendário, o detalhe e os totais usam a mesma regra.
- Os selos de Agendado, Chegou e Cancelado não mudaram.
- Entrega antiga sem situação continua "Agendado".

Testado com dois computadores (11 itens): agendar com "Confirmado", selo na linha do tempo e no outro computador, detalhe com "CHEGOU", totais mudando ao marcar "Chegou", "Chegou" gravado no Firebase e no outro computador, "Voltar", exclusão nos dois, nenhum erro.

## Vale e cartão de ponto avisam os outros computadores; Estoque em React (17/12/2026, v348)

**Defeito corrigido (vales entre computadores):** a gravação do vale vai direto ao Firebase por transação. Por isso não mudava o carimbo `erp/_ts`, que avisa os outros computadores para se atualizarem. O carimbo só mudava quando o `saveDB` tinha algo novo para enviar, e o vale já estava gravado.
- Teste com dois computadores abertos no mesmo Firebase (cópia da produção de 17/12): o vale lançado no computador A não aparecia no B. "Papel" e "Desfazer" também não.
- O B só via a mudança quando alguém gravava outra coisa ou quando a página era recarregada.
- Enquanto isso, a Folha calculada no B não descontava o vale novo, e a impressão em lote no B saía sem ele.
- Agora, depois de lançar, editar, assinar, marcar papel, desfazer ou excluir um vale, o sistema muda `erp/_ts` (`window.__erpAvisarOutrosComputadores`, em `firebase-sync.js`).
- O computador que gravou não se recarrega com o próprio aviso: o carimbo entra em `_fbTsPendentesProprios`, como no `saveDB`.
- Várias gravações seguidas (papel em lote) mandam um aviso só, 300 ms depois da última.
- Gravação recusada não avisa ninguém.
- A importação do cartão de ponto do RH iD tinha o mesmo problema (grava direto em `erp/pontoBatidas`) e passou a avisar também.
- A regra do Firebase já aceitava: `_ts` exige só `erpAccess`, e `_user` precisa ser o próprio usuário. Não precisa publicar regras.
- Testado com dois computadores (7 itens): lançar, papel, desfazer e excluir no A aparecem no B sem recarregar, e a lista do B mostra o vale novo.

**Migração do Estoque:**
- A tabela "Posição por Material", a busca e os totais do topo passaram para React e TypeScript.
- Regras: `web/modules/stock/domain/stock.ts`. Tela: `ui/StockList.tsx`. Ligação: `web/erp/stock.tsx`.
- O cálculo dos números continua no `app-core.js` (`_estoqueListaSnapshot`, entregue por `erpStockListBridge`): materiais, nomes antigos, apelidos, ajustes e as compras e vendas do servidor.
- A tela React calcula o saldo (menos de 50 g vira zero), o valor e a situação, e faz a busca.
- "Editar", "+ Novo Material" e excluir continuam nas funções antigas.
- A busca antiga do `operations-polish.js` escondia linhas da tabela por fora. Ela saiu, e a busca agora é da própria tela, com o mesmo campo e a mesma contagem ("8 de 124 registros"). A busca continua depois que a tela se atualiza.
- Conferência com a cópia de produção: os 124 materiais, os números, os selos, os botões, os totais do topo e quatro buscas saíram iguais à versão antiga.
- Testado na tela (18 itens): lista e totais, busca por nome e por situação, busca mantida depois de atualizar, Editar com ajuste de pátio gravado no Firebase, novo material, excluir com e sem confirmação, recusa de excluir material com movimento, aviso de erro com "Tentar de novo", preço mudado em outro computador aparecendo sem recarregar, nenhum erro na tela.

## Viagens em React; baixa do acerto do motorista e edição que recalcula o acerto (17/12/2026, v347)

**Pedido da cliente (17/12, 11h38):** dar baixa nas viagens quando o motorista acerta o que deve, como já existe nos vales.
- Cada viagem com acerto a fazer tem o botão "✔ Dar baixa" na lista e na ficha ("Baixa do acerto").
- A pergunta diz quem acertou e o valor. Exemplos: "O motorista devolveu R$ 60,00." ou "A empresa reembolsou R$ 260,00.".
- A baixa grava na viagem quatro campos: `acertoQuitado`, `acertoQuitadoEm` (data de hoje), `acertoQuitadoPor` (usuário) e `acertoQuitadoValor` (valor do acerto naquele dia). Nenhum outro campo muda.
- A lista mostra "✅ Baixa dd/mm/aaaa", "⏳ Pendente" ou "Nada a acertar". O topo conta os acertos pendentes, e o novo filtro "Acerto" separa Pendentes e Com baixa.
- "↩ Desfazer" (lista) e "↩ Desfazer baixa" (ficha) apagam os quatro campos. A viagem volta para pendente.
- A gravação é por transação. Se outro computador já deu baixa, ou se o acerto mudou depois que a tela foi aberta, a baixa é recusada com aviso. Nada é gravado.
- A baixa não lança nada no caixa nem no banco, como a baixa do vale. Ela só marca que o acerto foi feito.

**Defeito corrigido (edição da viagem):** "Editar viagem" gravava o novo adiantamento e as refeições, mas mantinha o `acertoDevolucao` antigo. Exemplo testado: adiantamento de 300 trocado para 400, com 240 de refeições. A ficha continuou mostrando "Devolver R$ 60,00", quando o certo é R$ 160,00.
- O "Gastos extras" da edição era gravado numa segunda vez, 80 ms depois, por um remendo do phase3.
- Agora a edição grava, numa vez só, os gastos extras, o total de despesas aprovadas (refeições + extras) e o acerto (adiantamento − despesas aprovadas).
- Na cópia da produção de 17/12, as 10 viagens tinham o acerto certo. Nenhuma precisa de correção de dados.
- Se a viagem já tinha baixa e a edição muda o valor, a lista mostra "valor mudou" e a ficha avisa para conferir e dar baixa de novo.

**Migração:**
- A lista, os filtros, a pesquisa e a ficha da viagem passaram para React e TypeScript.
- Regras: `web/modules/trips/domain/trips.ts`. Telas: `ui/TripList.tsx` e `ui/TripRecord.tsx`. Ligação: `web/erp/trips.tsx`.
- O `renderViagens()` continua cuidando dos totais do topo, do formulário de Nova viagem e de "Custos e limites", e pede à tela React para se redesenhar.
- Editar, excluir e imprimir a ficha continuam nas funções antigas (`editViagem`, `excluirViagem` e a impressão do `final-ops.js`).
- Os filtros ganharam ids novos (`vg-fil-motorista`, `vg-fil-mes-viagem`, `vg-fil-acerto-viagem`). Um remendo do phase3 reescreve as opções de `#vg-fil-mot`, e isso quebrava o React.
- O filtro de motorista tem as mesmas opções de antes: funcionários ativos com matrícula, mais quem só aparece em viagens antigas.
- Conferência com a cópia de produção: as 10 viagens, as 10 fichas, os totais do topo e "Por motorista" saíram iguais à versão antiga, sem limite de alimentação e com limite de R$ 70,00 ("Excedeu" e "Dentro do limite").
- Regras do Firebase: `erp/viagem` já exigia permissão de frota para ler e gravar. Não precisa publicar regras.

Testado na tela (28 itens):
- contagem e filtro de pendentes;
- "Nada a acertar" sem botão;
- cancelar a pergunta não grava;
- texto da pergunta;
- a gravação no Firebase muda só os quatro campos;
- selo com a data de hoje, contagem de pendentes caindo de 9 para 8, filtro "Com baixa";
- ficha com "por Elaine" e "Imprimir ficha";
- desfazer pela ficha apaga os campos;
- reembolso (acerto negativo);
- editar recalcula o acerto e os extras;
- editar depois da baixa mostra "valor mudou" e o aviso;
- conflito com outro computador é recusado;
- a baixa muda `erp/_ts`, e outro computador vê a baixa sem recarregar;
- excluir pergunta antes;
- pesquisa, motorista e mês;
- "Nova viagem" abre o formulário;
- nenhum erro na tela.

## Vales em React; a pesquisa vale para "Marcar todos" e para a impressão em lote (17/12/2026, v346)

**Defeito corrigido:** na aba Vales, a pesquisa ("Pesquisar vale, funcionário ou observação...") filtrava só a tabela. "Marcar todos" e "Imprimir recibos em lote" continuavam usando todos os vales do período. Na cópia da produção de 17/12, a pesquisa pelo funcionário com mais vales mostrava 11, mas "Marcar todos" marcava 45 e a impressão em lote saía com 45 recibos, de todos os funcionários.
- Agora marcar, imprimir e "Marcar como assinados no papel" usam o que aparece na lista: filtros de situação, mês, ano e dia, mais a pesquisa.
- O título da impressão mostra a pesquisa (ex.: "11 recibo(s) · Todos os períodos · busca: reinaldo").
- A contagem mostra "Registros exibidos: 11 de 45" quando há pesquisa.
- Pesquisa sem resultado agora avisa ("Nenhum vale encontrado para …"). Antes, a tabela ficava em branco.
- Se um vale marcado for escondido pela pesquisa, a impressão avisa, como já fazia com o filtro de mês.

**Migração:**
- A lista, a contagem, a pesquisa, a paginação e os totais do topo passaram para React e TypeScript.
- Regras: `web/modules/vouchers/domain/vouchers.ts`. Tela: `ui/VoucherList.tsx`. Ligação: `web/erp/vouchers.tsx`, que assume `renderVales`.
- O `app-core.js` entrega os dados por `erpVoucherListBridge.snapshot` (vales, funcionários, filtros, marcados e dia de pagamento).
- A seleção, o recibo, a impressão em lote, a assinatura, o papel, a edição e a exclusão continuam nas funções antigas.
- `_valeListaFiltrada` pergunta à tela React o que está visível (`erpVoucherListView.filtered`).
- Conferência com a cópia de produção: 8 combinações de filtro (ativos, todos, inativos, mês, ano, dia) deram as mesmas linhas, botões, selos, totais do topo e contagem da versão antiga.

Testado na tela (27 itens):
- pesquisa em todas as páginas;
- "Marcar todos" só do que aparece;
- cabeçalho marcado pela metade;
- impressão dos marcados e da pesquisa;
- "Desmarcar todos";
- aviso de pesquisa sem resultado;
- paginação;
- "📝 Papel" e "↩ Desfazer";
- papel em lote;
- "📄 Recibo", "✏️ Editar", "🗑️ Excluir" (pergunta antes) e "✍️ Assinar";
- inativos como somente leitura;
- filtro de mês e o total do topo;
- vale lançado em outro computador aparecendo sem recarregar.

## Lista de Adiantamentos em React; busca vale para a lista toda (17/12/2026, v345)

**Defeito corrigido:** na aba Adiantamentos, a lista mostra 25 por página e a busca ("Buscar por fornecedor" e "Buscar banco") só olhava a página aberta. Na cópia da produção de 17/12, buscar "GAUCHO" mostrava 5 dos 104 adiantamentos dele, e "CRIZAN" não mostrava nenhum, embora ele tenha 2. Quem procurava um adiantamento antigo achava que ele não existia.
- Causa: dois remendos antigos (`phase1-finance.js` e `phase2-feedback.js`) trocaram a busca da tela por um filtro que escondia linhas da página já desenhada.
- Agora a busca procura em todos os adiantamentos e depois pagina. Ela aceita fornecedor, código, compra, obs, forma, banco, empresa ou valor, sem diferenciar acento nem maiúscula ("joao elias" acha JOÃO ELIAS). A busca de banco olha o banco de saída. As duas valem juntas. Buscar volta para a página 1, e a busca continua depois que a lista se atualiza.

**Migração:**
- Lista, totais do topo e Histórico (total por fornecedor e cartões por banco) passaram para React e TypeScript.
- Regras: `web/modules/advance-list/domain/advance-list.ts`. Tela: `ui/AdvanceList.tsx` e `ui/AdvanceHistory.tsx`. Ligação: `web/erp/advance-list.tsx`, que assume `renderAdiantamentos`.
- O `app-core.js` só entrega os dados (`erpAdvanceListBridge.snapshot`, em `_adtListaSnapshot`). Saíram `_renderAdiantamentosLista` (cerca de 150 linhas) e os dois remendos de busca.
- Editar, Excluir e a Empresa digitada na linha chamam as mesmas funções de antes.
- Conferência com a cópia de produção: as 621 linhas (ordem, código, data, fornecedor, valor, forma, banco, empresa, compra, situação, obs e botões), os três totais do topo, as 59 linhas do total por fornecedor e os 12 cartões por banco saíram iguais à versão antiga.

**Excluir adiantamento:** a pergunta dizia "Excluir o adiantamento ADT… de F007?", com o código do cadastro. Agora diz "… de GAUCHO (F007), R$ 134.642,10 de 17/12/2026?".

Testado na tela (20 itens): busca por nome, sem acento, por banco e as duas juntas; Limpar; aviso quando não acha; paginação; Editar abre a janela; Excluir pergunta; Empresa na linha grava pelo servidor; Histórico com os quitados abrindo no cartão; adiantamento gravado por outro computador aparece sem recarregar.

## Ficha do fornecedor em React (17/12/2026, v344)

- A tabela e os quatro totais da Ficha do fornecedor passaram para React e TypeScript, com o mesmo visual, as mesmas linhas, os mesmos botões e o mesmo saldo.
- Regras: `web/modules/supplier-ledger/domain/ledger.ts`. Tela: `ui/SupplierLedger.tsx`. Ligação: `web/erp/supplier-ledger.tsx`.
- Saíram do `app-core.js` cerca de 230 linhas do desenho antigo e as funções `_ffEhDebito`, `_ffEntryAmount` e `_ffAdvanceClosingSplit`. `_ffClosingAdvanceUses` ficou, porque o Fluxo de Caixa usa.
- Conferência com a cópia de produção de 17/12: as 525 fichas (todos os fornecedores e, nos que têm mais de 3 linhas, também o período de 15/11 a 05/12), 2.468 linhas, saíram iguais à versão antiga em data, situação, descrição, valor, saldo, cor da linha, botões e totais.
- Mudanças visíveis:
  - acentos: "Nenhuma movimentação encontrada", "período anterior", "MOVIMENTAÇÕES";
  - a impressão ("Imprimir / PDF") não leva mais os botões Editar/Excluir numa sexta coluna sem título.
- Testado na tela: Editar do adiantamento abre a janela oficial e a ficha volta ao fechar; Excluir, Devolvido, Desfazer e "Levar para Contas a Pagar" perguntam antes; o filtro Pendentes continua depois de redesenhar; impressão e imagem do WhatsApp com os 4 totais e todas as linhas; quem não tem permissão de compras carrega pelo servidor, sem Editar/Excluir na compra; falha do servidor mostra "Tentar de novo", que carrega.

**Conciliação no Sicredi depois da troca de conta (17/12, uso, sem mudança no sistema):** a Elaine desfez a conciliação da ANELIZE no Itaú, excluiu a importação errada e importou o arquivo no Sicredi às 9h48. Foi o caminho certo. Às 9h59, porém, conciliou a linha de R$ 75.400,00 de 30/11 ("RZ METAIS", com o CNPJ do cadastro do GAUCHO) com os dois lançamentos do CRIZAN (R$ 18.163,65 e R$ 20.006,55), e a linha ficou "parcial". O par certo é "Adiantamento: GAUCHO" de 30/11, R$ 75.400,00. O CRIZAN tem linhas próprias no extrato (12/11 e 26/11). Passo a passo enviado: desfazer a conciliação da linha de 75.400 e refazer as três.

## Formulário do pedido de compra em React; conciliação diz em qual conta está o lançamento (17/12/2026, v343)

**Formulário do pedido de compra (aba "Lançamento"):**
- Passou para React e TypeScript, com o mesmo visual, os mesmos campos e os mesmos botões.
- Regras: `web/modules/purchase-order/domain/order-form.ts`.
- Sequência de salvar, editar, desfazer e usar adiantamento: `application/order-controller.ts`.
- Chamadas à API: `application/purchase-api.ts`.
- Tela: `ui/PurchaseOrderForm.tsx`.
- `purchase-order.js` caiu de 2.509 para 297 linhas. Ficou só o que grava nas listas da tela depois que o servidor confirma (ticket, contas a pagar, adiantamentos, cheques, preços e materiais).
- A compra nova não muda nada na tela antes da resposta do servidor. Se o servidor recusar, não há o que desfazer.
- Numa queda de conexão, a nova tentativa usa o mesmo número e a mesma operação, e o servidor não duplica a compra.

Defeitos da tela antiga corrigidos na migração:
- apagar "Observações", "Ordem de compra", "Desconto" ou "Frete" e salvar mantinha o valor antigo; agora fica vazio (ou zero);
- a permuta de um pedido aberto antes ficava guardada e aparecia no pedido seguinte; agora cada pedido começa sem permuta;
- trocar o fornecedor na aba "Lançamento" apagava os itens digitados; agora os itens ficam, e só os itens que vieram de uma pesagem saem.

**Conciliação: lançamento de outra conta.** A tela da v341 escondia da lista, sem explicar, o lançamento que no ERP saiu de outra conta. O escritório achava o nome (caso CRIZAN, R$ 20.006,55 e R$ 18.163,65, ambos no Sicredi) e não conseguia conciliar.
- Agora a movimentação mostra: "Este valor está no ERP em outra conta: … (sicredi manuela (BC-001), 12/11/2026)", com o que fazer.
- Pesquisar o nome e não achar nada nesta conta mostra onde estão os lançamentos com esse nome.
- O aviso também aparece quando a conta aberta tem outro lançamento com o mesmo valor, mas de outra pessoa, e o da outra conta tem o nome do extrato. É o caso do ANDRÉ, R$ 10.000,00 em 30/11: no Itaú havia o "Saldo inicial — FABIO DARCI" de R$ 10.000,00, e o adiantamento do ANDRÉ está no Sicredi.
- Regra pura em `elsewhere()` de `public/modules/banking/reconciliation-domain.js`.
- Na cópia de produção, 113 das 269 movimentações do arquivo do Sicredi importado no Itaú passam a mostrar o aviso.

**Conferência:**
- 1.454 testes passando. Os testes que liam o formulário antigo passaram a usar as regras novas, o controlador com uma ponte simulada (`test/support/purchase-order-harness.mjs`) e o HTML gerado pela tela.
- As regras do formulário deram o mesmo resultado que a tela antiga em 3.792 de 3.792 conferências com os pedidos de produção, e em 10 de 10 casos de crédito.
- Pela tela (Chromium), pedido de compra, 32 conferências em dois roteiros:
  - pesagem → pedido → salvar;
  - compra nova com adiantamento, descrição detalhada, observações e condição "0 30" (2 parcelas em Contas a Pagar, adiantamento Quitado);
  - edição pelo Histórico, com o preço mudando e a última parcela fechando o novo saldo;
  - observação apagada fica vazia;
  - os 3 botões de impressão.
- Pela tela, conciliação, 21 conferências: aviso na linha, aviso na busca, recusa do arquivo errado, excluir importação e importar na conta certa.

## Impressão do pedido de compra e "Pesagens a fechar" em React (17/12/2026, v342)

**O que mudou:**
- A impressão do pedido de compra (notinha) saiu do `purchase-order.js` e passou para TypeScript (`web/modules/purchase-order/domain/order-print.ts`). Ela abre pelos mesmos botões: Histórico, detalhe da compra e canhoto.
- A fila "Pesagens a fechar" da Compra de Sucata passou para React, com o mesmo visual e os mesmos botões ("✏️ Impureza" e "Abrir pedido →").
- O formulário do pedido (aba "Lançamento") continua na tela antiga.

**Conferência:**
- Impressão: as 413 notinhas da cópia de produção de 17/12 geraram exatamente o mesmo documento na versão antiga e na nova, caractere por caractere (só a hora de emissão muda).
- Duas diferenças de propósito, sem efeito nas notinhas de produção:
  - compra antiga sem código de fornecedor não puxa mais CNPJ e endereço de outro fornecedor que também esteja sem código;
  - item vazio ou lista de adiantamentos fora do formato não derrubam mais a impressão.
- Pela tela (Chromium), 13 conferências:
  - a fila mostra só pesagem de compra concluída (venda fica fora), a mais nova primeiro, com o peso somado dos itens ou dos bags;
  - "Abrir pedido" abre o pedido com fornecedor e material da pesagem;
  - salvar cria a compra no servidor, a pesagem vira Consolidado e sai da fila;
  - os 3 botões de impressão abrem o mesmo pedido, com valor total do adiantamento, abatido, pagamento posterior, saldo a pagar e saldo devedor do fornecedor;
  - nenhum erro no navegador.
- Rotina conferida e mantida: a correção automática de adiantamento da `phase3-homologation.js` refaz o saldo de compra antiga ignorando pagamento posterior, mas só vale para compra sem confirmação do servidor e com recibo de adiantamento. Nenhuma compra de produção está nesse caso (0 de 413). Não é defeito em uso.

**Testes:**
- `test/purchase-order-web.test.js`: fila (quais pesagens, ordem, peso por itens, bags ou total), busca da compra pela chave ou pelo número, fornecedor sem código.
- `test/purchase-order-print.test.js` e `test/purchase-installments.test.js` passaram a testar a impressão nova, com as mesmas verificações de antes (30 casos de notinha).

## Extrato de outra conta é recusado na importação; "Importações" para excluir arquivo importado na conta errada (17/12/2026, v341)

**O que estava acontecendo na produção:**
- Na conta BC-003 (itau manuela) foram importadas 269 movimentações de 03/11 a 30/11.
- O arquivo era do Sicredi:
  - dos 120 lançamentos do ERP no BC-001 (sicredi manuela) entre 16 e 30/11, 109 estão nesse arquivo com o mesmo valor;
  - só 2 dos 31 lançamentos do BC-003 no mesmo período aparecem nele;
  - o arquivo tem "INTEGR.CAPITAL SUBSCRITO", cobrança de cooperativa.
- A única conciliação feita até então ligou um PIX de R$ 9.977,55 do "Itaú" à conta a pagar CPPO_T1551, que no ERP foi paga pelo Sicredi.

**Defeitos:**
1. A importação lia o número da conta do arquivo (`ACCTID`), mas, quando não batia com o cadastro, só perguntava "Conta do OFX difere da selecionada. Importar mesmo assim?". A pergunta não dizia de qual conta era o arquivo e passava com um clique. O banco do arquivo (`BANKID`) não era conferido.
2. Não havia como desfazer uma importação: a regra do Firebase só deixa criar movimentação importada, nunca apagar.
3. A lista de sugestões mostrava contas a pagar e a receber pagas por outro banco. A conta paga pelo Sicredi aparecia como sugestão para a movimentação do Itaú e foi aceita.

**Correção:**
- **Importar OFX** (`accountProblem` em `reconciliation-domain.js`):
  - **recusa** quando o banco do arquivo é outro: o banco vem pelo número no arquivo, e o do cadastro pelo nome da conta (Sicredi, Itaú, Santander, Ailos/Viacredi, Nubank e outros). A mensagem é, por exemplo: "Este arquivo é do Sicredi e a conta aberta é itau manuela (BC-003), do Itaú. Pelo número da conta, o arquivo é de sicredi manuela (BC-001)…";
  - **recusa** quando o número da conta do arquivo bate com outra conta cadastrada e não com esta. Aceita o número com ou sem dígito, com agência na frente ou com zeros à esquerda;
  - **recusa** um arquivo de outra conta quando esta já tem extrato importado de um número diferente;
  - quando o número é diferente e não bate com nenhuma conta cadastrada, pergunta mostrando os dois números;
  - cada movimentação importada passa a guardar o banco, a conta e o lote do arquivo (`ofxBank`, `ofxAccount`, `batchId`). A regra do Firebase já aceita esses campos.
- **Botão "Importações"** no topo da conciliação:
  - lista os arquivos importados na conta: quando, quem, quantas movimentações e de que período;
  - "Excluir importação" tira da conciliação as movimentações daquele arquivo. Não altera nenhum lançamento do ERP;
  - fica travado enquanto alguma movimentação do arquivo estiver conciliada, classificada ou arquivada: é preciso desfazer antes;
  - no servidor é a ação `discard-import`. Ela confere de novo que nenhuma está conciliada, marca as movimentações como excluídas em `bankReconciliationState/<conta>/discarded` (quem ainda está com a tela antiga aberta não consegue conciliá-las), apaga e registra quem excluiu em `erp/bankReconciliationDiscards/<conta>`;
  - importar o mesmo arquivo de novo depois funciona normalmente.
- **Sugestões:**
  - lançamento do extrato de outra conta e conta a pagar ou a receber paga ou recebida por outro banco não aparecem mais como sugestão;
  - o servidor recusa com "O título CPPO_… foi pago ou recebido pela conta BC-001, não por esta. Concilie no extrato daquela conta ou confira se o arquivo importado é desta conta.";
  - conta ainda em aberto, ou paga só com adiantamento (sem banco), continua aparecendo.
- **"Lançar despesa"** também avisa quando o mesmo valor está lançado em outra conta ("…da conta sicredi manuela (BC-001)… Esse lançamento é de outra conta: confira se o extrato importado é mesmo desta conta").

**O que o escritório precisa fazer na produção** (só pela tela, depois da v341):
1. Conciliação do BC-003 (itau manuela): clicar no PIX de R$ 9.977,55 de 27/11 (ANELIZE) e em "Desfazer conciliação".
2. Botão "Importações" e "Excluir importação" no arquivo de 269 movimentações.
3. Abrir a conciliação do BC-001 (sicredi manuela) e importar o mesmo arquivo lá.
4. Para o Itaú, baixar o extrato do Itaú e importar no BC-003.

**Testes:**
- `test/reconciliation-wrong-account.test.js`: arquivo do Sicredi no Itaú, outra conta do mesmo banco, própria conta em vários formatos, número diferente sem outra conta, conta que já recebeu outro arquivo, nomes dos bancos; conta paga por outro banco recusada; excluir importação recusada com conciliada e feita depois de desfazer; movimentação excluída não pode ser conciliada pela tela antiga; reimportar libera.
- Pela tela (Chromium, `browser/conc-conta.mjs`): 18 conferências, incluindo o mesmo arquivo recusado no Itaú e aceito no Sicredi, e a saída da compra sugerida no Sicredi.

## Conciliação abre a próxima pendente e lança despesa paga direto do extrato; Histórico de compras em React (17/12/2026, v340)

**Pedido da cliente (16/12):**
- Depois de conciliar uma movimentação, o painel continuava nela, e era preciso procurar a próxima na lista.
- Para um PIX que ainda não estava no ERP (ex.: manutenção), ela queria descrever e lançar ali mesmo.

**Avaliação:**
- O primeiro item era uma falha da tela: o trabalho é em sequência e o painel parava numa movimentação já resolvida.
- O segundo já existia em parte, em "Mais ações", mas em dois caminhos ruins:
  - "Registrar movimento no ERP" grava só a saída no banco com o texto do banco, sem conta a pagar nem categoria, e depois ainda é preciso conciliar;
  - "Criar título financeiro" cria a conta a pagar **Pendente**. Quem depois dá "Pagar" em Contas a Pagar tira o dinheiro do banco uma segunda vez.

**O que mudou:**
- **Próxima pendente:**
  - a tela abre na primeira movimentação pendente;
  - depois de conciliar, classificar ou arquivar, abre a próxima pendente da lista (ou a primeira, se era a última) e rola a lista até ela;
  - o aviso diz "Próxima movimentação pendente aberta.".
- **"Lançar despesa"** (só em saída do banco ainda não conciliada, para quem tem permissão de Contas a Pagar):
  - campos: descrição (já vem com o texto do banco), categoria (com sugestões), favorecido (opcional) e empresa (já vem a empresa da conta);
  - se o ERP já tem lançamento de mesmo valor até 7 dias antes ou depois, aparece o aviso para marcar esse lançamento em vez de lançar outro;
  - "Lançar despesa e conciliar" pede confirmação e então, no servidor:
    1. cria a conta a pagar (`tipoForn: despesa`, vencimento = data do banco);
    2. paga essa conta pela própria conta bancária, na data do banco (gera a saída `LB-PG-` no extrato do ERP);
    3. concilia a movimentação do banco com essa saída, com a categoria e a descrição.
  - Repetir o pedido não duplica: cada passo usa identificador fixo por movimentação, e uma marca em `erp/bankReconciliationExpenses/<banco>/<movimentação>` guarda o que já foi feito. Se a internet cair no meio, clicar de novo termina o que faltou.
  - Duas pessoas ao mesmo tempo: a segunda recebe "Outra pessoa está lançando esta despesa agora. Aguarde e clique em Atualizar.".
  - Recusas: entrada do banco ("Para entrada, use \"Registrar movimento no ERP\""), movimentação já conciliada, classificada, arquivada ou conciliada em parte ("Desfaça antes..."), sem categoria ou descrição, perfil sem Contas a Pagar.
- **Painel "Conciliado"** mostra o tipo em português (Extrato do ERP, Conta a pagar, Conta a receber), a descrição e o código, no lugar de "payable · CPPO_...".
- A regra continua: conciliar com um lançamento que já existe **não** dá baixa em nada. Só o "Lançar despesa" paga, porque ele mesmo cria a conta.

**Histórico de compras em React:**
- Os 4 cartões do topo da Compra de Sucata e a aba "Histórico" passaram para React (`web/modules/purchase-history/`), com as mesmas regras de antes.
- Conferência pela tela: com 45 notinhas de teste (paga, pendente, parcial, aguardando preço, consolidada, pesagem aberta, venda misturada, saldo negativo, crédito de fornecedor), a tela antiga e a nova mostraram os mesmos cartões, a mesma contagem e as mesmas linhas, na mesma ordem, em 5 combinações de filtro. A única diferença é o peso com separador de milhar (8.070,5 kg em vez de 8070.5 kg).
- Também conferido: compra gravada em outro computador aparece sem apagar o que está digitado no filtro; "Pagar" abre a baixa de Contas a Pagar; o lápis abre o pedido na aba Lançamento.

**Testes:**
- `test/reconciliation-expense.test.js` (servidor de verdade com banco simulado): conta paga, saída no banco na data do extrato, movimentação conciliada; repetir não duplica; retomada depois de interrupção; recusas; outra pessoa lançando;
- `test/reconciliation-reopen-ui.test.js`: próxima pendente, formulário de despesa e painel "Conciliado";
- `test/purchase-history-web.test.js`: regras do histórico (visíveis, ordem, adiantamento aplicado, filtros, créditos, totais e cartões).
- Pela tela (Chromium): 19 conferências na conciliação e 24 no histórico, sem erro no navegador nem na API.

## Adiantamento que não pode ser excluído diz o motivo e o que fazer (16/12/2026, v339)

**Defeito 1: devolução parcial.**
- Na Ficha do fornecedor, "Registrar devolução" de parte do adiantamento cria uma parte separada ("Devolução parcial", `origem: 'devolucao'`, `adiantamentoOrigem` = original) e baixa o valor do original.
- Depois disso, editar ou excluir o original era recusado com "O movimento bancário deste adiantamento está divergente (valor)", porque a saída do banco continua com o valor cheio.
- A tela mostrava "precisa de conferência com o extrato bancário... Peça ao responsável pelo financeiro". Na edição, a mensagem ainda dizia "A exclusão foi impedida".
- A recusa certa já existia para a devolução total: "Este adiantamento tem devolução registrada. Desfaça a devolução na Ficha do fornecedor antes de alterar ou excluir."
- **Correção:**
  - `hasRefund` (advance-rules) também considera devolvido o adiantamento que tem uma parte de devolução ligada a ele. Editar ou excluir recebe a recusa `ADVANCE_REFUNDED`, com a mensagem acima.
  - A recusa por divergência do banco diz "alteração" na edição e "exclusão" na exclusão.
  - Na Ficha do fornecedor, o adiantamento com devolução parcial fica sem os botões Editar e Excluir, como já acontecia na devolução total. O botão "Desfazer" continua na linha da devolução.
- Na produção não há devolução parcial até hoje, então nenhum dado precisa de ajuste.

**Defeito 2: a tela escondia a explicação.**
- Ao excluir um adiantamento, toda recusa sem tratamento próprio aparecia como "Não foi possível concluir a exclusão... Solicite suporte ao administrador".
- Exemplo comum: adiantamento em cheque com um cheque já compensado. O servidor responde "O cheque nº X deste adiantamento já foi compensado. Para alterar ou excluir o adiantamento, primeiro reabra o cheque em Cheques a compensar", mas a tela trocava pela mensagem genérica.
- **Correção:** recusas de regra (erro 4xx com código) aparecem como "Não excluí: " seguido da explicação do servidor. Só falha inesperada (5xx) continua com a mensagem de suporte.

**Conferência pela tela em 16/12, com a cópia da produção e o servidor de verdade:**
- **Adiantamento de fornecedor:**
  - PIX com saída no banco;
  - editar valor e banco no mesmo lançamento;
  - devolução parcial com entrada no banco;
  - desfazer devolução;
  - excluir;
  - cheque da empresa com 2 cheques a compensar, sem saída na hora e com saída ao compensar;
  - cheque de terceiro compensando sem tirar do banco.
- **Compra de Sucata:**
  - com adiantamento: pagar parte em Contas a Pagar, editar e excluir (desfazendo o pagamento antes);
  - sem adiantamento: "Compensar adiantamento" em Contas a Pagar, excluir no 🕒 e excluir a compra.
- **Venda com 2 parcelas:** receber uma com banco, editar (a parcela recebida fica travada) e excluir (desfaz o banco e devolve o estoque).
- **Vale:** criar, assinar na tela, recibo com a assinatura e excluir.
- Cliques em todas as abas sem erro.

**Testes:**
- `test/advance-refund.test.js`: devolução parcial; editar ou excluir dá `ADVANCE_REFUNDED`; depois de desfazer, exclui com o lançamento do banco;
- `test/advance-friendly-review-flow.test.js`: cheque compensado e devolução mostram a explicação; erro 500 continua com a mensagem de suporte, sem detalhe técnico.

## Ficha da aba Clientes mostra todos os materiais da venda (16/12/2026, v338)

**Defeito.**
- Na aba Clientes, a linha da venda mostrava só o primeiro material ("Venda NF V0051 — ALUMINIO DURO 100 %"), mas o peso somava todos.
- A janela "Ficha Financeira" já listava todos.
- Com a Venda rápida, que aceita vários materiais na mesma carga, a aba escondia parte da venda.
- Achado na conferência do pacote pago, que lançou uma venda com dois materiais.

**Correção:** a linha lista todos os materiais da venda, sem repetir ("— COBRE, LATÃO"). Peso e valor não mudam.

**Conferência do pacote pago (v328) em 16/12, simulador com a cópia da produção e o servidor de verdade (23 de 23):**
- **Venda rápida:**
  - botões nas duas fichas;
  - total da carga com vários materiais;
  - número V00xx na sequência de Vendas;
  - grafia do cadastro;
  - saída do estoque (100 kg e 50,5 kg);
  - Vendas (mês) do Painel subiu o valor da venda;
  - conta a receber com o vencimento;
  - aparece em Vendas;
  - "Já recebido" lança no banco na data.
- **"✔ Recebido" na linha:** baixa a venda e lança no banco, e a ficha mostra "pago".
- **Receber pagamento:**
  - prévia da mais antiga para a mais nova;
  - parcela paga em parte fica com o resto em aberto;
  - uma entrada só no banco;
  - a sobra vira crédito;
  - dinheiro no caixa fica fora do extrato;
  - Estornar desfaz tudo.
- **Vale:** "📝 Papel" e "marcar vários como assinados no papel".
- **Também na tela, com o servidor de verdade:**
  - Cheques a compensar: o da empresa (adiantamento) sai do banco ao compensar, o de terceiro não, e Reabrir tira a saída;
  - extrato do banco: lançamento manual de saída e exclusão, com o saldo atualizado.

**Teste:** `test/client-ficha-tab.test.js` (venda com três itens de dois materiais).

## Lápis para corrigir pagamento lançado pela ficha do cliente (16/12/2026, v337)

**Pedido da Elaine (16/12), ajuste do pacote da v328.**
- Para corrigir só o banco ou a data de um pagamento lançado pelo "Receber pagamento", era preciso estornar e lançar de novo.
- Entre 13h35 e 13h44 a Elaine estornou os 32 pagamentos do ANDERSON para refazer. Os estornos desfizeram contas, créditos e extrato sem sobra.
- Depois ela tirou as vendas V0039 e V0049, trocou o saldo anterior por um débito de R$ 6.319,76 (04/12) e lançou a V0050 (R$ 169.049,28).

**O que mudou.**
- **Onde fica:** cada linha de pagamento das duas fichas (aba Clientes e janela "Ficha Financeira") tem ✏️ ao lado de "↩ Estornar".
- **A janela "Corrigir pagamento":** mostra valor, vendas e crédito, só para leitura, e deixa mudar:
  - data, forma e banco;
  - no pagamento em cheque, número, banco e bom para de cada cheque. A forma continua Cheque, e valor e quantidade de cheques não mudam.
- **No servidor:** ação nova `payment-edit` em `/api/finance/receivables` (`editClientPayment`), com as mesmas permissões do "Receber pagamento".
  - Usa as mesmas recusas de data (futura, ano errado) e de banco obrigatório do recebimento.
  - Recusa:
    - trocar para cheque ou de cheque (`METHOD_CHANGE_NOT_ALLOWED`);
    - pagamento estornado;
    - parcela mudada por fora (`PAYMENT_CHANGED`);
    - cheque com número que o cliente já tem;
    - pedido sem mudança (`NOTHING_CHANGED`).
  - Atualiza:
    - as contas a receber do pagamento (data, forma, banco);
    - o crédito que sobrou (data, forma, banco e a data da observação);
    - os cheques em Cheques de clientes.
- **Extrato:**
  - Troca de banco ou data muda o mesmo lançamento `LB-FP-` (mesmo id, mesmo valor).
  - Passar para dinheiro sem banco tira o lançamento (com marca de excluído).
  - Voltar para banco cria um lançamento novo, respeitando a data de corte de `legacyRepairs`.
- **Histórico:** o pagamento guarda `edicoes` com o antes, o depois, quem e quando. O estorno continua funcionando depois da correção.
- **Extrato na tela:** `_crAplicarResultado` troca o lançamento atualizado na lista. Antes, só acrescentava lançamento novo.

**Simulador com a cópia de 16/12, pela tela e com o servidor de verdade:**
- PLAZINCO, pagamento de R$ 42.439,00: o banco passou de BC-015 para BC-001 no mesmo lançamento, sem lançamento a mais.
- A conta a receber, a tela de Bancos e a janela da ficha mostram o banco novo.
- Pagamento em cheque do ANDERSON: número e data corrigidos em Cheques de clientes e na ficha da aba.
- O estorno depois da correção funciona.

**Testes:**
- `test/client-payment.test.js`:
  - correção de banco e data no mesmo lançamento;
  - dinheiro tira do extrato, e banco de novo cria lançamento;
  - recusas e perfil de vendas;
  - correção de cheques.
- `test/client-ficha-tab.test.js`: lápis nas duas fichas.
- `test/customer-ledger-forms.test.js`: formulário da correção (valores atuais pelas contas, pelo crédito e pelos cheques; o pedido leva só o que mudou).

## Cheque no "Receber pagamento" da ficha do cliente (16/12/2026, v336)

**Defeito.**
- O "Receber pagamento" da ficha do cliente (v328) aceitava PIX, TED, Depósito, Dinheiro, Boleto e Cartão.
- Faltava Cheque, que o "✅ Receber" de Contas a Receber já aceitava ("Recebido em cheques? ＋ Adicionar cheque").
- Queixa da Elaine em 16/12: o ANDERSON pagou em cheque e não havia como dizer isso na ficha.

**Correção.**
- **Forma de pagamento:** "Cheque" entra na lista (`PAYMENT_METHODS`). Ao escolher Cheque:
  - somem o campo de valor e a escolha de banco;
  - aparece "Cheques recebidos", com número, banco, valor e bom para de cada cheque, e o botão "＋ Adicionar cheque";
  - o valor do pagamento é a soma dos cheques.
- **No servidor (`client-payments.ts`):**
  - Recusa pagamento em cheque sem cheque (`CHEQUES_REQUIRED`), com cheque inválido (`cleanCheques`), com valor diferente da soma dos cheques e com cheque que já está na lista do cliente (mesmo número e banco).
  - Pagamento de uma venda só aceita cheques que somam o aberto da venda. Para outro valor, a mensagem manda usar o "Receber pagamento" geral.
  - Não lança nada no extrato. O cheque vai para `erp/chequesCli/<cliente>` como Pendente, tipo Recebimento, com `clientPaymentId`. A conta a receber recebe forma Cheque e banco "—".
- **Estorno:**
  - Apaga os cheques do pagamento.
  - É recusado se algum cheque já mudou de situação (`CHEQUE_ALREADY_USED`: "Volte a situação para Pendente em Cheques de clientes antes de estornar.").
- **Cheques de clientes:**
  - Cheque que veio da ficha não pode ter número, banco ou valor trocados, nem ser excluído por lá. A mensagem manda estornar pela ficha.
  - Mudar a situação (Compensado, Devolvido) continua livre.
  - Como os outros cheques de recebimento, não serve de crédito em venda.
- **Fichas:**
  - O pagamento aparece uma vez só: "Pagamento R$ X (Cheque) — cheques nº …". O cheque não é contado de novo como depósito.
  - Cheque devolvido vira débito: "Cheque nº … devolvido (era do pagamento de …)" na aba da ficha e "CH DEVOL. … ⚠️ não pago" na janela.
  - As duas fichas conferem nos 36 clientes da cópia de 16/12.

**Testado no simulador com a cópia da produção (16/12), pela tela e com o servidor de verdade:**
- dois cheques para o ANDERSON (R$ 4.000);
- prévia "em 2 cheque(s)… Não entra no extrato";
- cheques Pendente com o vínculo do pagamento e nenhum lançamento novo no extrato;
- uma linha na ficha;
- estorno apagando os cheques.

**Conferência da produção em 16/12 (uso, não defeito):**
- **ANDERSON:** a Elaine lançou 30 pagamentos pela ficha (05/11 a 11/12, R$ 244.074,87, cada um com entrada no extrato).
  - O lançamento manual "SALDO ANTERIOR AO SISTEMA" (R$ 252.311,71, 02/12) continua na ficha, e por isso o recebido fica contado duas vezes.
  - Depois de lançar todos os pagamentos, inclusive os em cheque, esse lançamento tem que ser excluído ou ajustado.
  - A diferença (R$ 8.236,84) deve ser o que foi pago em cheque.
- **Os 39 pagamentos da ficha:** cada um tem a entrada no extrato com o mesmo valor e banco, e as contas e créditos somam o valor pago.
- **Outras áreas:** sem diferença nova em compras x contas, adiantamentos, extrato, cheques, vales, almoxarifado (só as diferenças de antes da v305), notinhas (404), recibos de vale (48) e de EPI (34). A varredura de cliques nas abas não achou erro.

**Testes:**
- `test/client-payment.test.js`: recebimento em cheque, validações e estorno (recusa com cheque compensado, mensagem de Cheques de clientes, cheque fora do crédito de venda).
- `test/client-ficha-tab.test.js`: pagamento em cheque contado uma vez, devolvido como débito, janela da ficha.
- `test/customer-ledger-forms.test.js`: formulário com cheque.

## Lista de funcionários vazia para quem não é do RH e aviso de regras não publicadas (15/12/2026, v335)

**Defeito.**
- A lista de funcionários (`FUNCIONARIOS`) vem de `erp/funcEdit`, que só o RH lê (`canHR`).
- Quem tem Almoxarifado, Coordenação ou EPI sem RH usava a lista guardada no navegador (`mm_funcionarios_edit`). Essa lista existe só se alguém do RH já entrou naquele computador.
- Num computador limpo, ou depois de limpar o navegador, a lista vinha vazia. Assim, não dava para lançar entrega de EPI, saída do almoxarifado por funcionário, advertência nem reunião.
- Funcionário novo ou desligado só aparecia certo para essa pessoa depois que alguém do RH entrasse no mesmo computador.
- Simulador com a cópia da produção, perfil da Marlene (Almoxarifado e Coordenação, sem RH) e navegador limpo: 0 funcionários.

**Correção.**
- Rota nova `GET /api/master-data/employees` (`server/modules/staff`). Ela devolve só matrícula, nome, cargo, situação, empresa, data de rescisão e se está ativo. Não devolve salário, CPF, endereço, banco nem documentos.
  - Responde a quem tem RH, Almoxarifado/Coordenação (`canCoordination`), EPI (`canSafetyGear`) ou Frota (`canFleet`). Os outros perfis recebem 403.
  - Funcionário excluído no RH (`erp/funcEditDel`) não vem na lista.
- Depois de cada leitura do servidor, quem não pode ler `funcEdit` e tem Almoxarifado/Coordenação, EPI ou Frota pede essa lista uma vez por sessão.
  - A lista é aplicada só na memória da tela.
  - Nada é gravado no navegador nem na nuvem. O cadastro do RH continua sendo gravado só por quem tem RH.
  - Nome, cargo e situação vêm do servidor. Funcionário que o RH excluiu sai da lista daquele computador.
  - As listas do Almoxarifado, da Coordenação, do EPI, de Viagem (motorista) e de Combustível são redesenhadas. O funcionário já escolhido num campo continua escolhido.
- Quem tem RH continua lendo o cadastro direto, como antes, e não chama a rota.

**Simulador com a cópia da produção (15/12, noite):**
- Marlene, navegador limpo: 28 funcionários, 25 ativos nas listas do Almoxarifado, das Advertências e do EPI, nenhum com salário ou CPF, nada gravado no navegador, cadastro do RH no servidor sem mudança.
- Só a aba EPI: o mesmo resultado.
- RH: lê o cadastro direto, sem chamar a rota.
- Compras e Adiantamentos: não recebe a lista.

**Aviso de regras do banco desatualizadas (novo na v335).**
- O gerador de regras (`npm run generate:rules:candidate`) passa a gravar também `server/shared/firebase/rules-fingerprint.ts`: a impressão (SHA-256) das regras de `database.rules.json`, sem depender da ordem das chaves.
- Rota nova `GET /api/admin/rules-status`, só para administradora. Ela lê as regras no ar (`db.getRules()`), compara com essa impressão e guarda o resultado por 10 minutos. Se não conseguir ler, responde "não sei" e a tela não avisa.
- Quando a administradora entra, a tela pergunta uma vez. Se as regras no ar forem diferentes das desta versão, aparece no topo: "Atualização incompleta: as permissões do banco de dados desta versão ainda não foram publicadas…". A faixa tem o botão Fechar.
- Na produção, em 15/12 à noite, a rota responde "desatualizadas", como esperado. Depois de rodar `deploy:rules:prod`, o aviso some em até 10 minutos.
- Um teste garante que a impressão confere com `database.rules.json`. Quem mudar as regras sem rodar o gerador vê o teste falhar.
- O aviso de gravação recusada dizia "registrado para a equipe técnica". Agora diz "ficou registrado para correção".

**Regras do Firebase da v331 ainda não publicadas.** A leitura das regras no ar em 15/12 à noite mostrou que `npm run deploy:rules:prod` da v331 não foi rodado.
- `erp/epi` ainda exige RH. `almoxa` e `almoxaMov` não aceitam a aba EPI. `bags` não aceita Coordenação. `despGrupo` não aceita Despesas do grupo.
- Enquanto isso, quem não é do RH vê o aviso "alteração(ões) não foram aceitas pelo Firebase" ao entregar EPI. A saída do almoxarifado é gravada, e o EPI é refeito a partir dela quando alguém do RH abre o sistema.
- As 34 entregas de EPI de 20/11 a 15/12 já foram refeitas no servidor, uma por saída do almoxarifado.
- A regra de `clientPayments` (v328) também não está no ar. Isso não muda nada, porque esse nó só é lido e gravado pelo servidor.

**Conferência da produção (15/12, 20h30):** compras x contas, adiantamentos, extrato, vendas x contas a receber, cheques compensados x saída no banco, vales e a conta das 377 notinhas, sem diferença.
- VICTOR (F664): depois do "Desfazer" da Elaine às 20h23, da correção da T3432 (de 8.526,5 kg para 7.218 kg) e do ajuste de R$ 60 da T3478, cada adiantamento fecha (usado mais saldo igual ao valor original), e T3432, T3478 e T2357 estão pagas com o valor da notinha.
- V0031 (MOISES): as 5 parcelas continuam sem entrada no extrato. Falta "↩ Reabrir" e "✔ Pago" (ver v317).

**Testes:**
- `test/staff-directory.test.js`: campos da lista do servidor, excluídos, permissão por perfil, aplicação na tela sem gravar nada e chamada depois de cada leitura.
- `test/rules-status.test.js`: impressão das regras, leitura das regras no ar (em dia, desatualizadas, ilegíveis) e aviso só para administradora.
- `test/api-endpoints-contract.test.js`: rotas novas só por GET e com login.

## Telas que mostravam menos para quem não tem a permissão de outro módulo: comparação aba por aba (15/12/2026, v335)

**Como foi achado.**
- O simulador abriu cada uma das 40 abas com a cópia da produção (lida em 15/12) duas vezes: como administradora e como um perfil que só tem aquela aba.
- O texto da tela dos dois lados foi comparado linha por linha, e as rotas recusadas (403) e os erros do navegador foram anotados.
- Antes da correção, 18 abas mostravam coisa diferente. As diferenças de defeito estão abaixo. As outras eram de esperar: botões e avisos só da administradora, aniversários que precisam do RH e nome do usuário no topo.

**Defeitos e correções (todos de leitura; nada novo é gravado):**
- **Viagem e Combustível:** quem tem Frota sem RH via a lista de motoristas vazia. A rota `GET /api/master-data/employees` passa a responder também a Frota, e as duas listas são redesenhadas quando a lista chega.
- **Vendas:** quem tem Vendas sem Financeiro não lê `contasReceber`. A situação da venda era calculada sem as parcelas, e 4 vendas da LATASA (NF 7269 e 7321, venda e complementar) apareciam "A prazo" com as parcelas já recebidas.
  - Rota nova `GET /api/finance/sales` (exige Vendas). Ela devolve só as contas a receber ligadas a vendas que existem, sem as excluídas, com no máximo 20 mil linhas.
  - A tela usa essa lista no lugar de `CONTAS_RECEBER` quando o perfil não tem Financeiro, e pede de novo depois de salvar, marcar como pago ou reabrir.
- **Adiantamentos:** quem não lê `fornecedores` via o código do fornecedor no lugar do nome. Agora a tela busca os nomes na rota de adiantamentos (`/api/finance/advance-banks`), que já existia, só para quem tem Adiantamentos.
- **Cheques a compensar:** quem tem Cheques sem Bancos via a lista de bancos vazia. Agora a tela busca os bancos em `/api/finance/bank-options` (só perfis que podem consultar bancos), e os bancos seguem a ordem do cadastro (BC-001, BC-002…), como para a administradora. Antes vinham em ordem alfabética, e a primeira página e as cores mudavam.
- **Fluxo de caixa:** a linha "Adiantamentos Forn." dava R$ 23.471,41 a menos para quem não lê as compras. O valor do adiantamento já usado em compra era contado como o resto, não como o original.
  - Agora o original é usado também quando o adiantamento tem `valorCompensado` (marcado quando uma compra usa o adiantamento).
  - Na cópia da produção, os totais conferem com os da administradora em todos os fornecedores e meses (R$ 18.803.824,66 no ano).
- **Despesas do grupo:** quem tem Despesas sem Financeiro não via as despesas lançadas em Contas a Pagar. Rota nova `GET /api/finance/payables` (exige Despesas do grupo). Ela devolve só as contas que não são de compra, sem as excluídas, com o nome da empresa do banco.
  - Excluir uma despesa que gerou conta a pagar confere essa conta pelo servidor antes. Se não conseguir conferir, avisa e não exclui.
- **Folha de pagamento:** quem tem Folha sem Frota não lia `viagem`, e as diárias de viagem ficavam fora da folha. Rota nova `GET /api/master-data/payroll-trips` (exige Folha), só com data, motorista e diárias, sem as viagens excluídas.
  - "Fechar folha" espera essas diárias chegarem. Se ainda estiverem carregando, avisa e não fecha.
  - Na produção de hoje as diárias são todas zero (10 viagens), então nenhuma folha fechada saiu errada.
- **Painel:** cartões de Compras, Vendas, Resultado, Estoque, Funcionários e Cheques mostravam zero para quem não tem aquela permissão. Agora mostram "—" e o motivo ("Sem acesso a Compras", "Precisa de Compras e Vendas"…).

**Sem correção, só registro:** Rodoviária/balança e Balanceiro mostram as listas de fornecedores e materiais vazias para quem só tem essas abas. A produção não tem nenhuma pesagem (as 377 notinhas são de compra) nem lançamento de combustível nessas abas, então elas não estão em uso.

**Depois da correção:** a comparação das abas corrigidas dá igual à da administradora, sem nenhuma rota recusada. No Painel, a única diferença é o "—" proposital. Em Viagem, o rótulo do motorista às vezes mostra o cargo e às vezes a matrícula, também para a administradora, conforme a ordem em que a lista é montada. O valor gravado é sempre o nome.

**Testes:**
- `test/sale-receivables-query.test.js`, `test/expense-payables-query.test.js`, `test/payroll-trips-query.test.js`: o que cada rota devolve, sem excluídos, limite de linhas e 403 para quem não tem a permissão.
- `test/cash-flow.test.js`: quem não lê as compras vê o mesmo total de adiantamentos de quem lê.
- `test/cross-module-client-guards.test.js`: a tela só pede bancos e nomes de fornecedores ao servidor quando o perfil pode, a ordem dos bancos segue o cadastro, e o painel mostra o motivo no lugar de zero.
- `test/api-endpoints-contract.test.js`: as rotas novas só por GET e com login.

## "Desfazer" recusava quando o resto do adiantamento tinha sido usado em outra compra (15/12/2026, v334)

**Queixa (15/12, 16h49).** Na notinha T3432 do VICTOR JOSÉ RAINERT DIAS, o "Desfazer" da compensação de 15/12 dava: "O adiantamento usado neste pagamento foi usado de novo depois. Exclua primeiro o pagamento mais recente." Com isso não dava para baixar o total da notinha.

**O que aconteceu.**
- O pagamento da T3432 (R$ 110.967,30) usou dois adiantamentos:
  - o de 11/12 inteiro (R$ 99.999,94);
  - R$ 10.967,36 do adiantamento de 15/12, que é de R$ 40.000,36.
- Depois, a T3478 usou o resto desse adiantamento de 15/12 (R$ 29.033,00).
- Quando um adiantamento acaba, o servidor deixa nele só o último pedaço e o marca "Quitado". O desfazer só sabia devolver um uso parcial a um adiantamento ainda "Pendente".
- A mensagem mandava excluir "o pagamento mais recente", mas esse pagamento é o da T3478, e a tela da T3432 não dizia isso.

**Por que é defeito.** Desfazer os R$ 10.967,36 da T3432 não mexe nos R$ 29.033,00 da T3478. A recusa vinha só da forma como o registro é guardado. Na produção, 87 dos 100 usos parciais de adiantamento em Contas a Pagar estavam travados assim.

**Correção (servidor):**
- Quando o resto do adiantamento foi usado depois por um pagamento de Contas a Pagar:
  - esse uso posterior vira uma "parte" (como já acontece em todo uso parcial);
  - o pagamento posterior passa a apontar para essa parte;
  - o valor desfeito volta livre no adiantamento.
- O outro pagamento continua pago, com o mesmo valor e a mesma data.
- A conta do outro pagamento fica travada durante a operação. Se estiver em uso, recusa e pede para tentar de novo, sem mexer em nada.
- Quando o resto foi usado por uma compra fora de Contas a Pagar, a mensagem diz em qual compra desfazer antes.
- Quando o resto foi devolvido pelo fornecedor, a mensagem pede para desfazer a devolução na ficha do fornecedor.
- A tela atualiza também a outra conta, sem precisar de F5.

**Simulação com a cópia da produção (15/12, depois da queixa):**
- T3432 desfeita:
  - adiantamento de 11/12 livre com R$ 99.999,94 (os R$ 0,06 continuam usados na T3249);
  - adiantamento de 15/12 livre com R$ 10.967,36;
  - T3478 continua "Pago" com R$ 39.895,90;
  - conta a pagar e notinha voltam a "Pendente" com R$ 110.967,30.
- Desfazer a T3478 em seguida devolve os R$ 40.000,36 inteiros.
- Dos 87 casos travados, 77 passam a desfazer. Em todos, saldo mais usado continua igual ao valor original do adiantamento.
- Os 10 que continuam recusados:
  - 7 têm o resto usado por compra fora de Contas a Pagar (T2441, T2763, T2881, T3905, T937 e duas vezes a T1869);
  - 2 têm o resto devolvido pelo fornecedor (F679 e F611);
  - 1 tem registro antigo que não bate (CPPO_T2981) e continua pedindo ajuda ao suporte.
- Na tela da notinha T3432 (navegador, servidor de verdade), o "Desfazer" passa e a tela se atualiza, sem erro.

**Enquanto a versão nova não sai** (o caminho funciona hoje):
1. Abrir a notinha T3478 e clicar em "Desfazer" na compensação de 15/12.
2. Abrir a T3432, clicar em "Desfazer", fazer a correção e salvar.
3. Usar o adiantamento de novo na T3432 e depois na T3478.

**Testes:**
- `test/advance-reversal.test.js`:
  - caso T3432/T3478 na regra;
  - mensagens de compra e de devolução.
- `test/payable-payment-reversal.test.js` (servidor com banco simulado):
  - desfazer o primeiro, usar de novo e desfazer na outra ordem;
  - resto usado na mesma conta em outro pagamento;
  - outra conta travada recusa sem mexer em nada.

## Conta paga em partes aparecia com o valor da última baixa (15/12/2026, v333)

**Onde.**
- Aba Contas a Pagar:
  - coluna de valor das contas pagas;
  - total da lista (o "N contas · R$ …" acima da tabela);
  - totais por dia e por empresa;
  - filtro de valor mínimo e máximo;
  - confirmações de exclusão.
- Aba Despesas do Grupo: contas lançadas direto em Contas a Pagar.

**Defeito.**
- Na baixa parcial, o servidor deixa em `valor` só o que falta pagar.
- Na baixa final, `valor` fica com o último pedaço e o status vira "Pago".
- O total pago fica em `valorPago` + `adtCompensado`, que é igual à soma do histórico de pagamentos.
- A lista mostrava `valor`. Por isso uma conta paga em mais de uma vez aparecia só com a última baixa.
- Exemplo: CPPO_T1203 (SILVIO ELIAS JUNIOR), paga em 4 vezes num total de R$ 69.723,99, aparecia como "R$ 0,13 Pago".
- O cartão "Pagas" já usava o total pago. Por isso o total da lista de quitadas não batia com o cartão.
- A tela antiga, antes do React, mostrava do mesmo jeito.

**Na produção (cópia de 15/12):**
- 95 das 349 contas pagas aparecem com o valor da última baixa.
- Em novembro, a lista de quitadas somava R$ 6.481.596,72. O cartão "Pagas" mostrava R$ 10.849.829,41.
- O total pago bate com o histórico de pagamentos nas 349 contas.
- Nas Despesas do Grupo, nenhuma conta vinda de Contas a Pagar foi paga em partes até hoje.
- Nenhum dado gravado está errado. Era só a soma da tela.

**Correção (só na tela, nada muda no banco):**
- Conta paga mostra o total pago. Conta em aberto continua mostrando o que falta pagar.
- O total da lista, os totais por dia e por empresa e o filtro de valor usam a mesma regra.
- Editar e pagar continuam usando o valor guardado. O servidor confere esse valor para não gravar por cima de outra pessoa.
- Nas Despesas do Grupo, a conta vinda de Contas a Pagar entra pelo valor total da despesa: o que falta mais o que já foi pago.

**Testes:**
- `test/payables-web.test.js`:
  - CPPO_T1203 com o total pago;
  - conta em aberto com o que falta;
  - total das quitadas igual ao cartão "Pagas";
  - filtro de valor mínimo;
  - Despesas pelo valor total.
- Simulação com a cópia da produção:
  - novembro, Quitadas: lista e cartão mostram R$ 10.849.829,41;
  - CPPO_T1203 mostra R$ 69.723,99;
  - no build anterior, a lista mostra R$ 6.481.596,72 e a CPPO_T1203 mostra R$ 0,13.

## Extrato do fornecedor no Canhoto somava pedaços do adiantamento (15/12/2026, v332)

**Onde.** Aba Canhoto de compra, ao escolher o fornecedor:
- quadro de adiantamentos (Total, Quitado e Pendente);
- filtro por período;
- "Gerar Extrato Completo", com WhatsApp, imagem e impressão;
- "Ficha Adiant.", também com WhatsApp, imagem e impressão.

**Defeito.**
- Essas telas somavam o campo `valor` de cada registro. Só que o servidor guarda esse campo de dois jeitos.
  - Compensação em Contas a Pagar: quando usa parte do adiantamento, cria um registro "parte" (`origem: 'compensacao_cp'`, `adiantamentoOrigem`) e deixa no original só o saldo. Quando usa o resto, o original fica "Quitado" com `valor` igual ao último pedaço.
  - Compra: quando usa parte, não cria registro e deixa no original só o saldo. Quando quita, volta `valor` para o valor original.
- Resultado:
  - adiantamento usado numa compra e depois quitado em Contas a Pagar aparecia só com o último pedaço;
  - adiantamento com parte compensada em Contas a Pagar e quitado depois numa compra contava a parte duas vezes.
- A Ficha do fornecedor e o Fluxo de caixa já faziam a conta certa. Só as telas do Canhoto erravam.

**Na produção (cópia de 15/12, 9h16):** 7 fornecedores com total de adiantamentos errado no extrato.

| Fornecedor | Extrato | Certo |
|---|---|---|
| F006 | R$ 584.745,31 | R$ 664.123,82 |
| F101 | R$ 83.943,14 | R$ 96.497,18 |
| F104 | R$ 3.228.259,06 | R$ 3.219.839,48 |
| F122 | R$ 112.377,85 | R$ 110.374,94 |
| F243 (SERJAO) | R$ 245.333,22 | R$ 300.776,02 |
| F311 | R$ 719.774,00 | R$ 694.828,80 |
| F619 | R$ 653.370,40 | R$ 645.864,65 |

- O valor original de cada adiantamento confere com a saída no extrato do banco em 445 de 445 casos.
- O valor pendente (saldo ainda não usado) já estava certo.
- Nenhum dado gravado está errado. Era só a soma da tela.

**Correção (só na tela, nada muda no banco):**
- Cada adiantamento aparece uma vez, com o valor original.
- As partes compensadas não viram linha separada nem somam de novo.
- Devolução do fornecedor sai do valor.
- "Pendente" é o saldo que falta usar. Linha pendente já usada em parte mostra "(saldo R$ …)".
- "Quitado" é o total menos o pendente.
- No filtro por período, a parte compensada dentro do período não aparece sozinha quando o adiantamento é de antes.
- A lista principal da aba Adiantamentos continua mostrando registro por registro, inclusive as partes, como antes. O indicador dela só soma o saldo em aberto, que já estava certo.

**Mesmo defeito no "Histórico" da aba Adiantamentos.**
- A tabela "Total por Fornecedor" e os cartões "Por Banco de Saída" também somavam `valor` registro por registro.
- Na cópia de 15/12, 9 fornecedores saíam errados: os 7 da tabela acima, mais F611 (R$ 607.783,85 em vez de R$ 604.785,51) e F679 (R$ 15.000,00 em vez de R$ 9.044,70; o resto do adiantamento foi devolvido).
- O total geral saía R$ 18.059.401,81. O certo é R$ 18.154.950,08.
- Agora a tabela usa a mesma conta do extrato:
  - Pendente é o saldo;
  - Quitado é o total menos o pendente;
  - Total é o valor original menos a devolução.
- Nos cartões por banco, cada adiantamento aparece uma vez, sem as partes. O valor de "Quitados" é a soma das linhas quitadas do cartão. A linha pendente já usada em parte mostra "(saldo R$ …)".

**Mesmo defeito nos adiantamentos de cliente.**
- No painel de adiantamentos de cliente (aba Adiantamentos e visão antiga da ficha), "Total Recebido" somava `valor`.
- Quando uma venda usa parte da sobra, o servidor deixa em `valor` só o saldo, e o recebido fica em `valorOriginal`. Por isso o total encolhia a cada uso.
- Agora a linha e o total usam o valor original. A linha pendente mostra também "(saldo R$ …)".
- A produção ainda não tem adiantamento de cliente. A v328 (receber pagamento na ficha) é que passa a criar essas sobras.

**Testes:**
- `test/supplier-statement-advances.test.js` cobre:
  - painel de adiantamentos de cliente (total pelo original e saldo na linha);
  - SERJAO (compra e depois Contas a Pagar);
  - F104 (Contas a Pagar e depois compra);
  - devolução, saldo pendente, partes antigas "Quitação parcial de", crédito e filtro por período;
  - todas as telas do Canhoto usarem a mesma soma;
  - Histórico da aba Adiantamentos (tabela por fornecedor, linha TOTAL e cartões por banco).
- Simulação com a cópia da produção:
  - os 54 fornecedores com adiantamento batem com o valor original;
  - na SERJAO, quadro, extrato, impressões e WhatsApp mostram R$ 300.776,02;
  - no build anterior, 7 fornecedores e a SERJAO saem errados;
  - no Histórico da aba Adiantamentos, os 54 fornecedores e a linha TOTAL batem. No build anterior, 9 fornecedores e o total geral saem errados.

## Entregas de EPI do Almoxarifado não ficavam gravadas (15/12/2026, v331)

**Queixa.** Nota da Marlene na Coordenação em 12/11: "meu controle de ipeis nao esta funcionando".

**Defeito.**
- A regra do banco para `erp/epi` exigia a permissão de RH (`canHR`), que só vem das abas Funcionários, Ponto, Folha e Vales.
- A entrega de EPI é feita no Almoxarifado ("Entrega de EPI"). A aba EPI também abre esse painel.
- Quem entrega sem uma dessas abas de RH tem a saída do estoque gravada, mas não o registro de EPI. A política do navegador (`rtdb-collection-policy.json`) nem envia o EPI.
- A tela mostrava "Entrega registrada" e o EPI aparecia no histórico do funcionário. Na leitura seguinte do servidor, a lista era zerada e a entrega sumia.

**Por que a pessoa tinha a lista de funcionários sem ter RH.** A lista fica guardada no navegador (`mm_funcionarios_edit`), por computador e não por pessoa. Quem usa um computador onde alguém de RH já entrou herda a lista dessa pessoa; num computador sem esse histórico, a lista vem vazia. Isso continua igual na v331. Uma lista de funcionários vinda do servidor para Almoxarifado e Coordenação fica para uma próxima versão, porque mexe no cadastro de funcionários.

**Na produção (cópia de 15/12, 8h20):** 28 entregas de 20/11 a 10/12 (luvas, óculos e sapatão), com saída em `erp/almoxaMov` (`origem: 'EPI'`, `epiId`), e nenhum registro em `erp/epi`.
- Entre elas estão as duas entregas de SAPATAO 36 para o Wellington em 20/11, com 17 s de diferença, já apontadas como provável registro repetido. O estoque só baixou uma. Depois da recuperação, as duas aparecem na aba EPI. Se for repetição, basta excluir uma pela lixeira da linha: isso apaga só o registro de EPI, não mexe no estoque, e a entrega excluída não volta.

**Correção.**
- `erp/epi`, `epiDeleted` e `epiDeletedV2` passam a aceitar RH, Coordenação/Almoxarifado (`canCoordination`) ou a permissão nova `canSafetyGear` (aba EPI).
  - Quem tem Almoxarifado ou Coordenação passa a gravar sem sair e entrar de novo.
  - Quem tem só a aba EPI precisa de um novo login para receber `canSafetyGear`.
  - `canSafetyGear` também lê e grava `erp/almoxa` e `erp/almoxaMov` (e as listas de excluídos). O botão "Registrar Entrega" da aba EPI abre o painel de entrega do Almoxarifado, e a entrega é uma saída do estoque. Sem isso, quem tem só a aba EPI via a lista de EPIs vazia e não conseguia entregar.
- Depois de cada leitura do servidor, se a pessoa leu `epi` e `almoxaMov`, a tela refaz o EPI de cada entrega que está no Almoxarifado e não está em `erp/epi`.
  - O código é o mesmo da entrega (`epiId`), ligado à saída (`_almoxMovId`).
  - Data, item, funcionário e quantidade vêm da saída.
  - O motivo escolhido e o CA não ficaram guardados na saída. A entrega volta com o motivo "Entrega de EPI" e o CA em branco; dá para completar em "Entregas do funcionário" → Editar.
  - Entrega excluída de propósito não volta (lista de excluídos).
  - Dois computadores fazendo isso ao mesmo tempo gravam o mesmo registro, sem duplicar.
- A saída antiga pelo formulário de movimentação também ganhou código fixo (`EPALX` + código da saída), pelo mesmo motivo.
- Advertências tinham o mesmo defeito. O formulário fica na aba Coordenação, mas `erp/advertencias` só aceitava RH. Uma advertência lançada por quem tem Coordenação sem RH aparecia e sumia no F5. Agora RH ou Coordenação gravam. A produção não tem nenhuma advertência gravada, e não há de onde recuperar as que se perderam.
- Bags da Coordenação tinham o mesmo defeito.
  - O quadro de bags fica na aba Coordenação, mas `erp/bags` e `erp/bagsMov` só aceitavam a permissão de Estoque (`canInventory`).
  - Entrada ou saída de bag lançada por quem tem Coordenação sem Estoque, Compra ou Vendas aparecia e sumia no F5.
  - Agora Estoque ou Coordenação gravam.
  - Na produção, `erp/bags` está com 0 novos e 0 usados e não existe nenhuma movimentação gravada.
- Despesas do grupo também.
  - A aba Despesas do grupo dá a permissão `canExpenses`, mas `erp/despGrupo` só aceitava `canFinance` (Contas a Pagar, Receber, Fluxo, Cheques ou Contas bancárias).
  - Quem tinha só a aba Despesas via a despesa sumir no F5. Agora `canFinance` ou `canExpenses` gravam.
  - A conta a pagar gerada junto continua exigindo Contas a Pagar no servidor. Sem ela, a tela avisa "Despesa salva, mas a conta a pagar não foi gerada".
  - As 4 despesas da produção foram lançadas pela Elaine e têm a conta a pagar ligada.
- O gerador de regras (`scripts/generate-granular-database-rules.mjs`) agora conhece o nó `clientPayments` da v328. Antes, gerar as regras de novo apagaria a regra desse nó.

**Publicação.** Rode `npm run deploy:rules:prod` antes do código ou junto com ele.
- As regras novas só ampliam quem grava EPI. O código antigo nem tenta gravar EPI de quem não tem RH, então publicar as regras primeiro é seguro.
- Se o código for antes, uma entrega feita nesse intervalo é recusada. O navegador guarda essa recusa por 12 horas antes de tentar de novo.

**Testes:**
- `test/epi-almoxarifado.test.js`: permissões, regras, política, recuperação das entregas, exclusões e duplicados.
- Simulação de tela com a cópia da produção, 17 conferências:
  - Elaine;
  - um perfil igual ao da Marlene (Almoxarifado e Coordenação, sem RH);
  - o mesmo perfil com a regra antiga, que reproduz o defeito: a entrega aparece e some no F5.
- No código publicado (v326), com o mesmo perfil, a entrega de EPI e a advertência somem no F5. Com RH, a entrega grava normalmente, o que confirma que a causa é a permissão.
- Perfil só com a aba EPI: no build anterior a esta mudança, a lista de EPIs do painel vem vazia e a entrega não acontece; no build novo, a entrega baixa o estoque, grava a saída e o EPI, e continua depois do F5.
- Bags e despesas, simulação com perfil só de Coordenação e com perfil só de Despesas do grupo: no código publicado, 4 das 6 conferências falham (bag e despesa somem no F5); no código novo, 6 de 6 passam.

## Manutenções e EPI fora da ordem de data (14/12/2026, v330)

**Defeito.** As duas listas ordenavam a data como texto. As datas ficam gravadas como dd/mm/aaaa, então a lista seguia o dia e ignorava mês e ano. Na produção, a manutenção de 25/08/2025 aparecia acima da de 04/12/2026.

**Correção.** As duas listas usam `_fcData2Ord`, a mesma conversão do Fluxo de Caixa. Ela aceita dd/mm/aaaa e aaaa-mm-dd. A mais nova fica em cima.

O mesmo defeito estava no "bom para" de três listas de cheques:
- o histórico por banco da aba antiga de cheques de fornecedor;
- os cartões por banco dessa aba;
- a lista de cheques de cliente.

O servidor grava o "bom para" do cheque de fornecedor como dd/mm/aaaa. Hoje a produção não tem cheques nessas listas (`erp/cheques` vazio), então ninguém viu o erro. As três passaram a usar `_fcData2Ord`. "Cheques a compensar" é a tela em React e já ordenava certo.

Nada muda nos dados. As outras listas por data já ordenavam certo: compras, viagens, almoxarifado, agenda, despesas em grupo, combustível, reuniões, advertências, lançamentos de banco e vales.

**Teste:** `test/date-order-lists.test.js`, com as 11 datas de manutenção da produção, datas mistas nos dois formatos e as três listas de cheques. Na tela, Manutenções e EPI foram conferidas com a cópia da produção.

**Sem defeito (14/12): compras editadas depois de pagas com adiantamento.** Hoje a Thais desfez e refez o uso de adiantamento em T3438, T3420 e T3148. É o caminho previsto pela tela:
1. Na edição, o botão "Desfazer" do quadro Pagamento devolve o valor ao adiantamento.
2. Ela salva o pedido com o valor novo.
3. A tela oferece usar o adiantamento de novo.

As três compras, as contas a pagar e os adiantamentos fecham na cópia das 19h.

## Cheque de terceiro: botão para pôr "Cheque de Terceiro" em todas as linhas; banco não acompanhava o tipo no lançamento (14/12/2026, v329)

**Queixa da Elaine (14/12).** Em Cheques a compensar, a coluna Banco mostrava "terceiros", "cheque terceiros" e "Cheque de Terceiro" misturados. "terceiros" é a conta de PIX de terceiros, não de cheque.

**Não era defeito.** A coluna mostra o texto do campo Banco de cada cheque. Trocar só o tipo em "Corrigir cheques" não muda esse texto.

Leitura da produção às 19h:
- A Elaine trocou hoje a ADRIANA de 30/11. O banco passou de "caixa" para "Cheque de Terceiro".
- Ela trocou também o ALAN CACHIMBO de 02/12. O banco passou de "terceiros" para "cheque terceiros".
- As linhas "terceiros" da tela são da FERRO VELHO BOA VISTA de 27/11 (20 cheques), que ainda está como cheque da empresa.

**Melhoria pedida.** Na janela "Corrigir cheques", com o tipo "Cheque de terceiro", aparece o botão `Pôr "Cheque de Terceiro" no banco de todas as linhas`.
- Ele troca o banco das linhas que não foram compensadas. As compensadas estão travadas e ficam como estão.
- Um aviso diz quantas linhas trocou.
- Nada é gravado até "Salvar cheques".
- Um cheque incluído na janela já vem com "Cheque de Terceiro" quando o tipo é de terceiro.
- O nome vem de `config.thirdPartyChequeBank`.

**Defeitos achados no "Novo adiantamento":**
- Ao escolher "Cheque" e depois "Cheque de Terceiro", a linha já aberta ficava com o banco da empresa ("sicredi manuela"). Agora, ao trocar o tipo, as linhas que ainda estão no banco padrão do tipo anterior passam para o padrão do novo tipo. Banco escolhido à mão não muda.
- "Vários iguais em sequência" usava o primeiro banco da lista ("sicredi manuela") mesmo com o tipo "Cheque de Terceiro". Agora o banco da sequência acompanha o tipo.

Nenhum cheque da produção foi gravado assim: todos os cheques de terceiro estão com nome de terceiro.

**Servidor:** sem mudança. Na cópia da produção, simulei a troca de tipo e banco nos 9 adiantamentos que faltam. Sete passam. Dois param no aviso em vermelho da janela:
- CICLO ADTMWKNSY9S7B746EA9: o cheque nº 850220 tem "bom para" 06/09/0202.
- SERJAO ADTMX7O06EH5CEEAAFF: o cheque nº 5 está sem emitente.

**Teste:** `test/advance-cheque-edit.test.js` (três casos novos). Simulação de tela com a cópia da produção, 25 conferências:
- FERRO VELHO, com 20 cheques, gravada pelo servidor e mostrada em Cheques a compensar;
- ALAN, com um cheque compensado;
- adiantamento novo;
- sequência.

## Venda rápida e Receber pagamento na ficha do cliente (14/12/2026, v328)

Recurso novo, pedido e aprovado pela cliente (Elaine) em 14/12. Vale para as duas fichas: a aba **Ficha do Cliente** e a janela **📋 Ficha Financeira do Cliente** (aberta por Vendas ou Clientes).

### ⚡ Venda rápida

Janela React (`web/modules/customer-ledger/ui/QuickSaleDialog.tsx`, aberta por `erpQuickSaleOpen(cliente)`). Tem data, linhas de material (lista do cadastro), peso e preço/kg; o total sai sozinho. Recebimento "A receber" (vencimento) ou "Já recebido" (data, forma e banco; dinheiro pode ficar sem banco).

A janela monta um `SaleOrder` (`quickOrder` em `web/modules/customer-ledger/domain/quick-sale.ts`) e grava pelo mesmo caminho da tela Vendas: `erpSalesBridge.save` → `POST /api/finance/sales` (`action:'save'`). Por isso, a venda:

- recebe o número V… da sequência de Vendas;
- tira do estoque, conta em Vendas e no Painel;
- cria a conta a receber;
- se "Já recebido", lança `LB-VD-…` no banco na data escolhida (a data vai como vencimento da parcela recebida; `receivedOn` usa essa data).

O preço vem da tabela do cliente (`_precoClienteVenda`) quando existe. Material fora do cadastro é recusado (`matchMaterials`), e estoque insuficiente pede confirmação, como em Vendas.

Adiantamento, cheque, permuta, pesagem da balança, edição, impressão, exclusão e NF continuam só na tela Vendas.

### 💵 Receber pagamento e ✔ Recebido

Janela React (`ClientPaymentDialog.tsx`, aberta por `erpClientPaymentOpen(cliente, vendaId)`). O servidor fica em `server/modules/receivables/application/client-payments.ts`, no mesmo endereço de Contas a Receber (`POST /api/finance/receivables`). Não foi criada função nova na Vercel.

| Ação | O que faz |
| --- | --- |
| `payment-preview` | Mostra quais parcelas o valor quita, sem gravar nada. Devolve `key` (`planKey`). |
| `payment-receive` | Grava tudo de uma vez. Recusa com `PAYMENT_CHANGED` se as parcelas mudaram depois da prévia (`expected` ≠ `key`). |
| `payment-reverse` | Estorna o pagamento inteiro. |

**Regra de distribuição** (`server/modules/receivables/domain/client-payment-rules.ts`):

- Entram as parcelas em aberto de venda (`vendaId`) do cliente, pelo nome normalizado (`nameKey`, aceita as duas grafias).
- Ficam de fora as parcelas de Permuta e as já recebidas.
- A ordem é data da venda, depois vencimento, depois número.
- Parcela coberta inteira vira Recebido. Parcela coberta em parte é dividida:
  - a original continua em aberto com o resto;
  - nasce uma conta nova recebida com a parte paga (`parteDe`, mesmo `vendaId`/`nf`).
- O que sobrar vira adiantamento de cliente (`erp/adtCli/<cliente>`, código `ADTC…`, `valorOriginal`, `clientPaymentId`). Ele aparece em Vendas para abater a próxima venda.

**O que é gravado** no confirmar:

- as parcelas, com `clientPaymentId`;
- **um** lançamento no banco `LB-FP-…` com o valor total, `clientPaymentId` e `origem:'pagamento-ficha'` (sem banco, só em Dinheiro, não lança);
- o registro `erp/clientPayments/<id>` (`alocacoes` com a forma e o banco anteriores de cada parcela, `sobra`, `movBancoId`, `status:'Ativo'`).

**✔ Recebido** na linha da venda é o mesmo pagamento com `saleId`. O valor é exatamente o que falta receber daquela venda, sem sobra.

**Estornar** (botão na linha do pagamento da ficha), tudo junto:

- as parcelas voltam a Pendente com a forma e o banco de antes;
- a parte dividida volta a se juntar à original, se esta ainda estiver em aberto; se não, vira conta própria em aberto;
- o lançamento sai do banco (com marca de excluído);
- a sobra é apagada;
- o registro fica como `Estornado`.

O estorno é recusado (`PAYMENT_CREDIT_USED`) se a sobra já foi usada numa venda: primeiro tira o crédito da venda.

**Travas** (sempre mandam desfazer pelo "Estornar" da ficha):

- Contas a Receber → estornar ou excluir a parcela (`RECEIVABLE_FROM_CLIENT_PAYMENT`);
- Vendas → reabrir ou excluir a venda (`SALE_HAS_CLIENT_PAYMENT`);
- Adiantamento de cliente → excluir a sobra (`ADVANCE_FROM_CLIENT_PAYMENT`);
- Extrato → alterar o `LB-FP-` (`MOVEMENT_FROM_CLIENT_PAYMENT`). No extrato, ele aparece como automático.

**Travas entre operações:** pagamento, venda, recebimento e crédito do mesmo cliente usam a mesma trava (`customerLockPath`). "Pago"/"Reabrir" da venda e "editar" de Contas a Receber passaram a pegar essa trava também.

**Quem pode:** perfis com Contas a Receber, Financeiro ou Vendas.

### Fichas

- **Linha do pagamento.** As parcelas e a sobra do mesmo `clientPaymentId` aparecem numa linha só: "Pagamento R$ X (forma · banco) — vendas V… — sobra R$ Y ficou de crédito", com "↩ Estornar" (`_fcPagamentosCliente`). O saldo da ficha não muda: soma o mesmo que antes.
- **Linha da venda.** Mostra "em aberto R$ X" ou "pago" e, se falta receber, o botão "✔ Recebido".
- **Botões.** "⚡ Venda rápida" e "💵 Receber pagamento" nas duas fichas. Na aba, o antigo "Pagamento recebido (crédito)" saiu; ele criava conta avulsa recebida e não baixava venda.
- **Novo lançamento.** Os tipos agora dizem "Entrega de metal — só acerto antigo" e "Depósito avulso — não dá baixa em venda", com um aviso.
- **Impressão.** A impressão da ficha esconde os botões.
- **Defeito corrigido junto:** a janela da ficha lia o peso só de `peso`/`kg` dos itens. As vendas guardam `qt` (kg), por isso o "Peso entregue" e o R$/kg das vendas ficavam vazios.

### Fluxo de Caixa

`_fluxoTotaisAno` recebe `adtCli`. A sobra de pagamento entra em "Vendas de Metais" na data do pagamento, pelo `valorOriginal`. Quando ela é usada numa venda, a conta "Adiantamento ADTC…" dessa venda não entra de novo. Assim, o pagamento inteiro entra uma vez, no dia em que o dinheiro entrou.

Adiantamento de cliente comum continua entrando quando é usado.

### Regras do banco

`erp/clientPayments` com leitura e escrita negadas no navegador (o padrão já negava; ficou explícito). Não precisa publicar regras para esta versão funcionar.

### Testes e conferência

- **Testes:**
  - `test/client-payment.test.js` (13);
  - `test/customer-ledger-forms.test.js` (5);
  - casos novos em `test/cash-flow.test.js` e `test/client-ficha-tab.test.js`;
  - `test/receivables-dates.test.js` ajustado.
- **`npm run check`:** 1356 testes.
- **Navegador**, com a cópia da produção de 14/12 e o servidor real gravando no banco simulado: 46 verificações.
  - **Pagamento:** ANDERSON recebe R$ 40.000. A V0039 (R$ 36.650,90) fica paga e sobra R$ 3.349,10 de crédito. Entra um lançamento de R$ 40.000 no banco, e o Fluxo de dezembro sobe exatamente R$ 40.000.
  - **Travas:** Contas a Receber recusa estornar essa parcela.
  - **Estorno:** desfaz tudo.
  - **Venda rápida a receber:** gera a V0048, com 2 materiais e R$ 15.515,00. O estoque baixa 1.000 kg.
  - **✔ Recebido** da V0048 lança no banco.
  - **Venda rápida já recebida:** é recusada sem banco e, com banco, lança no extrato.
  - **Janela da ficha:** com as linhas novas e o peso.

## Notinha somava duas vezes o adiantamento usado em mais de uma conta da compra (14/12/2026, v327)

**Defeito.** No resumo "Situação financeira do pedido", a linha "Valor total do(s) adiantamento(s)" soma o valor total de cada adiantamento usado. Cada uso vira uma linha. Quando o mesmo adiantamento é usado em duas contas da mesma compra (conta da compra e conta de ajuste, ou duas parcelas), ou em dois pagamentos da mesma conta, o valor total entrava uma vez por uso. A linha "Saldo devedor anterior" tinha o mesmo erro.

O defeito só aparecia nessas duas linhas; "Total pago / abatido" e "Saldo a pagar" estavam certos.

**Notinhas da produção afetadas** (cópia de 14/12, 13h30, todas as 347 geradas com e sem a correção):

| Compra | Linha | Antes | Agora |
| --- | --- | --- | --- |
| T2781 (GAUCHO) | Adiantamentos novos | R$ 747.495,70 | R$ 732.495,70 |
| T2441 | Adiantamentos novos | R$ 244.456,80 | R$ 142.334,90 |
| T2881 | Adiantamentos novos | R$ 257.386,00 | R$ 178.693,00 |
| T507 | Adiantamentos novos | R$ 339.524,00 | R$ 322.051,00 |
| T1678 | Adiantamentos novos | R$ 99.831,75 | R$ 89.831,75 |
| T243 | Saldo devedor anterior / adiantamentos novos | R$ 199.093,31 / R$ 418.805,00 | só "descontado" R$ 90.039,31 / R$ 358.205,00 |
| T1511 | Saldo devedor anterior | R$ 28.970,68 | só "descontado" R$ 14.485,34 |

Em cada uma, a diferença é exatamente o valor de um adiantamento contado a mais. Na T243 e na T1511, a sobra anterior foi usada inteira; por isso a notinha agora mostra só a linha "Saldo devedor anterior descontado".

**Agora:** `printOncePerAdvance()` soma o valor de cada adiantamento uma vez, pelo código. A tabela de detalhe continua com uma linha por uso, cada uma com o valor total daquele adiantamento.

**Conferido:** nas 347 notinhas, total menos pago é igual ao saldo a pagar, e o saldo é igual ao da compra.

**Teste:** `test/purchase-order-print.test.js` (dois casos novos).

## Fluxo de Caixa e Fiscal abriam no ano de 2026 mesmo em 2027 (14/12/2026, v326)

**Defeito.** O campo "Ano" da Fluxo de Caixa vinha com `value="2026"` escrito no HTML. Com isso, `renderFluxo()` nunca trocava pelo ano atual, porque o campo nunca estava vazio. No Fiscal, `_popularAnosFiscais()` mantinha o ano que já estava no seletor, e o HTML marcava 2026 como escolhido. O seletor do mês fiscal já ia para o ano atual; os outros três não: Resumo anual (`fiscal-sel-ano-anual`), Impostos (`fiscal-imp-ano`) e Apuração (`apur-ano`). A partir de 1º/01/2027, essas telas abririam em 2026, e quem não reparasse veria os números do ano anterior.

**Agora:**

- **Fluxo de Caixa:** o campo vem vazio no HTML e a tela preenche com o ano atual.
- **Fiscal:** na primeira vez que a tela monta os anos, os quatro seletores vão para o ano atual (`dataset.anosProntos`). Depois disso, se a pessoa escolher outro ano, a escolha fica até recarregar a página.

**Conferido no navegador** com a cópia da produção e o relógio em 05/01/2027: a Fluxo abre em 2027 ("TOTAL ENTRADAS 2027") e os quatro seletores do Fiscal em 2027. Antes da correção, anual, impostos e apuração abriam em 2026.

**Teste:** `test/year-turnover-defaults.test.js`.

**Varredura de 14/12, 12h15 (só leitura da produção):**

- **T2858:** a compra que estava "Pendente" com parte paga foi acertada pela Thais: −231,5 kg de devolução e R$ 81.030,50 de adiantamento usado. Está "Pago", com R$ 151.030,50 abatidos.
- **Contas e telas:** o saldo a pagar da Compra de Sucata (R$ 1.690.629,07) mais os saldos iniciais do SERJAO e do FELIPE AF é igual ao aberto de Contas a Pagar de sucata (R$ 1.777.430,40). O cartão "Pagas (dezembro)" bate com a soma de `valorPago` mais `adtCompensado`. O estoque do Painel bate com o da tela de Estoque.
- **Navegador:** as 45 abas e 138 botões, agora com todas as permissões, inclusive Agenda de Entregas e Coordenação, rodaram sem erro.
- **Ordenação de datas:** conferi as listas que ordenam a data como texto. Todas guardam a data como "aaaa-mm-dd", exceto a tabela antiga de manutenções (`renderManutencoes`), que fica escondida; a ficha do veículo ordena certo.

## Vale assinado no papel (14/12/2026, v325)

**Pedido da Elaine (14/12).** Os funcionários assinam o recibo impresso, não o computador. O vale só saía de "⏳ Pendente" com assinatura desenhada na tela, então todos ficavam pendentes. O selo não muda valor nenhum: a Folha desconta o vale do mesmo jeito.

**Agora:**

- **Na linha do vale:** o botão "📝 Papel" marca o vale como assinado no papel. O selo vira "✅ Assinado no papel", e passar o mouse mostra a data e quem marcou. "↩ Desfazer" volta para Pendente, com confirmação.
- **Vales marcados (a mesma marcação da impressão em lote):** o botão "Marcar N como assinados no papel" aparece quando há vale pendente marcado. Ele grava um por um, pela mesma transação da edição (`_valeAtualizarSeguro`), e pula os que já estão assinados. Se um vale falhar porque foi mudado em outro computador, o aviso diz quantos foram marcados, e o vale que falhou continua marcado.
- **Campos gravados no vale:** `assinadoPapel: true`, `assinadoEm` (data de hoje) e `assinadoPapelPor` (usuário).
- **Assinatura desenhada na tela** continua igual e tira a marca de papel. Na reimpressão, o recibo diz "Assinado no papel em dd/mm/aaaa".

**Teste:** `test/vales-paper-signature.test.js`.

## Folha de Pagamento não descontava os vales; "Fechar Folha" lançava outro valor; reais com três casas (14/12/2026, v324)

### Vales fora da Folha

**Defeito.** O campo "Mês Referência" do Novo Vale grava o mês como `2026-12`, porque `phase1-operations.js` transforma o campo em seletor de mês. A Folha só reconhecia "Dezembro/2026" ou "12/2026". Por isso, nenhum vale com mês de referência era descontado, e a coluna Vales da Folha ficava em R$ 0,00. Na cópia de 14/12, todos os 48 vales têm mês de referência nesse formato. Os de dezembro são 22, somando R$ 26.949,41, e quase todos foram dados em 30/11 para descontar em dezembro.

**Segundo defeito no mesmo lugar.** O "📋 Fechar Folha / Lançar C.Pagar" fazia outra conta, diferente da tela:

- não descontava o vale-transporte;
- pegava os vales pela data em que foram dados, não pelo mês de referência.

Por isso, o valor lançado em Contas a Pagar não era o "TOTAL LÍQUIDO" mostrado. Na produção, nenhuma folha foi lançada em Contas a Pagar até hoje, então nada foi pago a mais.

**Agora:**

- **Uma conta só:** a tela e o "Fechar Folha" usam `_folhaCalculo(f, mes)`. O valor lançado é o mesmo TOTAL LÍQUIDO da tela.
- **Mês do desconto:** `_valeMesReferencia(v)` lê o mês de referência em `2026-12`, `12/2026` ou "Dezembro/2026". Sem referência, vale a data do vale, como antes.
- **Custo Anual:** usa a mesma regra para a coluna Vales.
- **Tela de Vales sem mudança:** os cartões "Vales do mês" e "Registros no mês" continuam contando pela data em que o vale foi dado.

**Resultado com a cópia de 14/12:**

| Mês | Vales descontados | Total Líquido |
| --- | --- | --- |
| Dezembro | R$ 24.115,72, de 20 funcionários | R$ 52.868,45 (era R$ 76.984,17) |
| Novembro | R$ 15.684,66 | R$ 61.299,51 |

Em dezembro faltam R$ 2.833,69 para os R$ 26.949,41: são do F005 ANDERSON, que está inativo e aparece em "Inativos — histórico".

**Teste:** `test/payroll-vales.test.js` confere três pontos:

- o vale com referência `2026-12` dado em 30/11 entra em dezembro e não em novembro;
- os formatos escritos à mão são reconhecidos;
- o "Fechar Folha" lança o mesmo Total Líquido da tela, com vale e vale-transporte.

`test/employee-inactive-history.test.js` passou a carregar a conta nova.

### Três casas decimais

**Defeito.** A Folha de Pagamento de dezembro mostrava "TOTAL INSS R$ 6.714,064", "TOTAL LÍQUIDO R$ 76.984,169", "PROV. 13º SALÁRIO R$ 7.460,071" e "PROV. FÉRIAS R$ 9.946,761". A causa estava no formato do dinheiro das telas antigas: `toLocaleString('pt-BR',{minimumFractionDigits:2})` sem `maximumFractionDigits`, que mostra até três casas quando a conta não fecha em centavos (7,5% de INSS, 1/12 do 13º, 1/3 de férias). O mesmo formato estava no `fmt` geral e em mais 126 lugares.

**Agora:**

- **Formatadores de dinheiro:** os 127 passaram a usar `{minimumFractionDigits:2,maximumFractionDigits:2}`. São 123 em `app-core.js` (inclusive o `fmt` da linha 12), 1 em `app-avisos.js`, 2 em `phase1-operations.js` e 1 em `master-data-forms.js`.
- **Sem mudança:** preço por kg (`preco` na tabela de preços e no item da venda) continua sem limite de casas, para um preço de R$ 4,125 aparecer inteiro. Na produção, todos os preços têm até duas casas.
- Só a tela muda. Os valores gravados e as somas continuam iguais.

**Teste:** `test/legacy-screen-totals.test.js` roda o `fmt` da tela e confere `6.714,06`, `7.460,07` e `2.500,00`. Também confere que os únicos formatos sem máximo de casas em `app-core.js` e `app-avisos.js` são as duas linhas de preço.

**Dado a conferir (não é defeito):** o plano de saúde de dezembro está lançado duas vezes em Contas a Pagar, os dois com R$ 7.196,05 e vencimento 20/12/2026. A Elaine lançou os dois em 24/11, com cerca de um minuto de diferença:

- um por Despesas Grupo, "BRADESCO", categoria "plano de saude", origem `despesas_grupo`;
- outro no parcelamento "plano de saude (2/24)".

A parcela 1/24, com vencimento 20/11/2026, continua Pendente.

## Recebimento de venda só com forma e banco (14/12/2026, v323)

**Defeito.** O "✔ Pago" da venda e o "Receber" de Contas a Receber davam baixa em parcela sem forma de pagamento ou sem banco. A conta ficava "Recebido" e entrava nas entradas do Fluxo de caixa, mas não ia para nenhum extrato. As LATASA NF 7358 (R$ 249.000,00 e R$ 31.492,83) estão assim desde 11/12: forma "—", banco "—". Por isso, em dezembro, o Fluxo tem R$ 500.761 de entradas a mais que os extratos (essas duas mais a V0031).

A v317 tinha mantido "parcela sem conta continua sem entrada no banco" para não travar o ✔ Pago. Os dados mostram que essa porta deixa recebimento sem destino. Na cópia de 14/12, 21 contas a receber em aberto estão com forma "—" e sem banco, e 4 em boleto sem banco.

**Agora:**

- **"✔ Pago" da venda:** recusa a baixa se alguma parcela em aberto estiver sem forma, "A prazo", ou em PIX/TED/boleto/cartão sem um banco cadastrado. A mensagem diz qual parcela: "A parcela de R$ 381.343,75 (vencimento 20/11/2026) está sem forma de recebimento. Edite a venda e escolha a forma e o banco da parcela, ou dê baixa em Contas a Receber → Receber." Nada é gravado até todas as parcelas estarem certas.
- **"Receber" de Contas a Receber:** sem conta bancária, só aceita Dinheiro (a opção "— Sem conta (dinheiro em caixa) —"). PIX, boleto ou forma vazia sem conta são recusados na tela e no servidor.
- **Sem mudança:** dinheiro em espécie e permuta continuam sem banco; adiantamento e cheque do cliente continuam como antes.
- O ✔ Pago passou a filtrar as contas pela venda também depois da consulta (`saleReceivables`), sem depender só do filtro do Firebase.

**Para a Elaine:** venda com parcela sem forma, como as da TRANSFORMA, MAVERICK e recycan, recebe de dois jeitos:

- em Contas a Receber → Receber, escolhendo a forma e a conta;
- ou editando a venda, preenchendo a forma e o banco da parcela, e depois ✔ Pago.

As LATASA 7358 continuam como estão até alguém fazer "↩ Reabrir", editar a parcela e dar "✔ Pago", como descrito na v317.

Testes: `test/sale-registry.test.js` ("✔ Pago recusa parcela sem forma ..."), `test/receivable-registry.test.js` ("baixa sem conta bancária só em dinheiro ...") e `test/receivables-web.test.js`.

## Ficha do cliente: "Entrega de metal" só com material do cadastro; ano errado nas datas da ficha (14/12/2026, v322)

Na ficha do cliente, a "Entrega de metal" com Material e Peso já desconta do estoque desde antes da v293, tanto na tela (`_estoqueMovimentos`) quanto no servidor (`stockMovements`, lista `deliveries`). A tela avisa "Lançamento salvo! Descontado do estoque." Dois defeitos ficavam nesse caminho:

- **Material digitado à mão.** O campo Material aceitava qualquer texto. Um "inox" ou "estampa" virava material novo no Estoque, com saldo negativo. É o mesmo defeito que a v319 fechou em Vendas (V0042). Agora o servidor só aceita material do cadastro (`erp/metais` e `erp/estoque`, sem os excluídos) e grava a grafia do cadastro ("estamparia" vira "ESTAMPARIA", também no histórico padrão "Entrega de metal - ..."). Lançamento antigo com material que saiu do cadastro continua podendo ser editado.
- **Peso sem material.** Entrega com peso e sem material era gravada e não saía do estoque, sem aviso. Agora é recusada com "Informe o material da entrega. Sem o material, o peso não sai do estoque." Entrega sem peso e sem material (como o "SALDO ANTERIOR DO SISTEMA" da BENDINI) continua aceita.

A conferência de ano da v320 não cobria a ficha do cliente. Agora a data do lançamento, do adiantamento, do cheque (data e "bom para") e do saldo inicial da ficha recusam ano fora de 2000–2099, com a mesma mensagem.

A lista de materiais do cadastro ficou num lugar só (`server/modules/inventory/domain/material-catalog.ts` e `application/material-catalog.ts`), usada por Vendas e pela ficha.

Testes: `test/client-credits.test.js` ("entrega de metal só com material do cadastro ..." e "ano digitado errado ...").

**Pedido da Elaine (14/12): lançar a venda direto na ficha e ver no total do mês.** Visto e não mudado:

- Desconto do estoque pela ficha já existe; basta preencher Material e Peso. Na produção, a única tentativa com material foi a da FUNDIPECAS em 02/12: ESTAMPARIA, 3.294,9 kg, lançada às 15:24. Às 15:26 ela foi excluída e a mesma carga virou a V0028 em Vendas.
- Fazer a entrega da ficha entrar em "Vendas (mês)" é regra nova, não defeito.
- A ficha já mostra toda venda do cliente como "Entrega". A mesma carga lançada na ficha e em Vendas aparece duas vezes na ficha e sai duas vezes do estoque. Isso já aconteceu em 23/11 por outro caminho (ver Estoque e permissões, 30/11).
- A entrega da ficha não cria conta a receber, não entra no Fluxo de caixa, não tem número de pedido e não lança recebimento no banco.

## Aviso falso de "lançado no banco" ao reabrir venda; totais do Painel e da Compra de Sucata (11/12/2026, v321)

**Compra de Sucata, cartões "Tickets (mês)" e "Total comprado (mês)".** Os dois somavam todas as compras desde o início do sistema. Em novembro isso não aparecia, porque o sistema começou em 17/11. Em dezembro, a tela mostrava 334 compras e R$ 20.620.445,20, e o Painel, 164 e R$ 9.004.955,73 para "Compras (mês)". Os dois cartões agora contam só as compras do mês corrente, com a data da compra nos dois formatos (DD/MM/AAAA e AAAA-MM-DD). "Total adiantado" e "Saldo a pagar" continuam com todas as compras, porque saldo em aberto não depende do mês. Conferido no navegador com a cópia: Painel e Compra de Sucata mostram 164 e R$ 9.004.955,73.

**Reabrir ou excluir venda recebida.** Ao reabrir ou excluir uma venda recebida em PIX, TED ou dinheiro com banco escolhido, a tela perguntava "Os recebimentos que esta venda lançou no banco serão desfeitos." O servidor ainda avisava "Confira o extrato: ... continua lançado no banco (lançamento antigo, sem vínculo)". Os dois avisos olhavam só se a parcela tinha banco preenchido, não se existia lançamento no extrato.

A V0031 e as LATASA 7358 foram recebidas com banco e sem entrada no extrato, então os dois avisos eram falsos. Isso aconteceu porque o recebimento foi antes da v317. Elaine via o aviso e podia achar que o extrato tinha entrada a apagar.

Agora:

- **Pergunta da tela:** só aparece quando alguma parcela tem lançamento ligado (`movBancoId`).
- **Aviso do servidor:** só sai quando existe no extrato uma entrada sem vínculo, com o mesmo valor e com o número ou o cliente da venda na descrição. É o caso das vendas recebidas antes de o servidor ligar o recebimento ao extrato.

A cópia de 11/12 não tem nenhuma entrada de venda sem vínculo. As quatro LB-CR da LATASA estão ligadas.

Testes: `test/sale-registry.test.js` ("reabrir: só avisa ...") e `test/legacy-screen-totals.test.js`.

**Total do estoque no Painel.** O Painel contava material com saldo negativo como zero, e a tela de Estoque soma o negativo. Por isso o Painel mostrava 621.321 kg e o Estoque, 606.580,6 kg (a diferença era o "inox" da V0042, −14.740 kg). O total do Painel agora soma igual ao Estoque e ignora resto menor que 0,05 kg. O gráfico continua sem barra negativa.

Conferido no navegador com a cópia: Painel 606.581 kg, Estoque 606.580,6 kg.

Conferido e sem defeito (cópia de 11/12, 15:52):

- **Adiantamentos de cliente:** `erp/adtCli` está vazio porque os sete adiantamentos lançados (ANDERSON, BENDINI, EVANDRO) foram excluídos pela Elaine entre 23/11 e 02/12. O saldo anterior deles foi para a ficha (`fcLanc`).
- **Contas a Receber:** em aberto R$ 11.328.405,87 (32), atrasado R$ 9.955.484,87 (21), recebido R$ 1.718.708,62 (22). Batem com a soma dos registros. Cada venda soma igual às suas contas, e não há conta sem venda.
- **"Fornecedores sem entrega há mais de 30 dias" no Painel:** os 123 da lista não têm nenhuma compra, nem pelo código nem pelo nome.
- **Datas AAAA-MM-DD:** só os `CP-AJUSTE-` de Contas a Pagar misturam os dois formatos, e as telas leem os dois.
- **As 45 abas abertas com a cópia:** sem erro, NaN ou "undefined".
- A aba antiga "Controle de cheques" (`tab-cheques`) mostra "Nenhum cheque", mas não está no menu. O menu usa "Cheques (Controle)".

Dado digitado, sem mudança no sistema:

- **V0041 (ALFUNDI, 10/12):** 300 kg de COBRE MEL a R$ 0,10/kg, total R$ 30,00. O preço do cobre mel nas outras vendas fica perto de R$ 68/kg, e nas compras perto de R$ 66/kg.
- **V0020 (HEADER, 24/11):** 1.776,5 kg de ANTIMONIO (ZAMAK) a R$ 1,00/kg. Nas outras vendas o preço fica perto de R$ 7,90/kg.
- Se o preço estiver errado, abrir a venda, corrigir o preço e salvar.

## Ano digitado errado em qualquer data financeira (11/12/2026, v320)

A v318 passou a recusar ano fora de 2000 a 2099 nas datas de adiantamento e de cheque, por causa do cheque nº 850220 com "bom para" 06/09/0202. O campo de data é o mesmo nas outras telas, e digitar "202" no ano vira 0202 em qualquer uma. Antes, conta a pagar com vencimento 0202 entraria em "Atrasadas", e lançamento do extrato com ano 2206 iria para o fim da lista. A mesma conferência agora vale para:

- **Compra:** data da compra, vencimento do saldo e vencimento de cada parcela, no lançamento e na edição; vencimento do saldo devedor mandado para Contas a Pagar.
- **Venda:** data da venda e data de cada parcela. A conferência fica em `validateOrder` e aparece na tela antes de enviar.
- **Contas a pagar:** vencimento e data do pagamento.
- **Contas a receber:** vencimento, data do recebimento e "bom para" dos cheques.
- **Bancos:** data do lançamento do extrato e data do saldo inicial.

A mensagem diz o campo e o ano, como na v318: "O vencimento da parcela 1 está com o ano 0202. Confira a data." A mensagem fica num só lugar, `wrongYear` em `server/shared/domain/dates.ts`. Datas que podem ser antigas de verdade, como a admissão de funcionário, não passam por ela.

Testes: `test/financial-date-year.test.js`.

Visto e não mudado nesta varredura (cópia de 11/12, 15:33):

- **T243 (KUKA, 17/11):** R$ 240.273,25 em produtos e R$ 208.227,06 no campo Frete, total R$ 448.244,31. O frete entrou numa edição de 18/11, junto com a divisão em 5 parcelas (8.321 + 28.312 + 52.000 + 30.000 + 329.611,31), pagas em 26/11 com 9 adiantamentos. O valor do frete é exatamente o que faltava para o total chegar a R$ 448.244,31. As outras compras com frete são do ALAN CACHIMBO, de R$ 2.530 a R$ 4.968. Se não houve esse frete, a KUKA tem R$ 208.227,06 a mais de adiantamento, e a ficha dela passaria de R$ 63.760,25 a pagar para R$ 144.466,81 a receber. Perguntar à cliente antes de mexer.
- **Painel x Estoque:** o Painel mostra 621.321 kg e o Estoque, 606.580,6 kg. A diferença é a linha "inox" (−14.740 kg): o Painel conta saldo negativo como zero (`Math.max(0, saldo)`), e o Estoque soma o negativo. Some quando a V0042 for acertada.
- **Fluxo de caixa x extrato:** em dezembro, o Fluxo tem R$ 500.761 de entradas a mais que o extrato. É exatamente a V0031 e as duas LATASA 7358, recebidas sem entrada no banco. As saídas do Fluxo passam do extrato em uns R$ 600 mil por mês porque adiantamento pago com cheque entra no Fluxo na data do adiantamento e só sai do banco quando o cheque compensa.
- **Saldo da conta:** a tela de Bancos soma o saldo inicial com todos os lançamentos, de qualquer data, e não usa a "Data do saldo inicial". O Sicredi Manuela tem 7 lançamentos antes de 18/11 (2 deles do "✔ Pago" da CRONIMET). Como só as saídas de compra e de adiantamento entram no sistema, o saldo da tela (−7,7 milhões) não serve para conferir com o banco.
- **Almoxarifado:** o SPRAY PRETO perdeu uma saída de 2 lançada em 03/12 às 07:16, antes de a v305 entrar no ar (08:27). O saldo do sistema está 2 acima do real; acertar numa contagem.
- **Telas da Elaine testadas com a cópia:** trocar a data da V0044 (já paga) e o material da V0042 (já paga) funciona. A ficha fica na ordem certa, e a baixa vai para o INOX 304.
- Contas a pagar (a pagar, vence hoje, atrasadas), adiantamentos em aberto e cheques pendentes batem com a soma dos registros.

## Venda com material fora do cadastro criava material novo com estoque negativo (11/12/2026, v319)

A Elaine lançou a V0042 (CRONIMET, 14.740 kg a R$ 2,50) com o material digitado "inox". Não existe material "inox" no cadastro, só INOX 201, INOX 304, CAVACO INOX 304 etc. A venda foi gravada assim, e a recuperação de materiais com movimento (`_recuperarMateriaisComMovimento`) cadastrou "inox" como material novo. O Estoque passou a mostrar a linha "inox" com −14.740 kg (NEGATIVO), e nenhum dos inox de verdade teve a baixa. O aviso de estoque insuficiente também não apareceu: `_vendaEstoqueDisponivel` devolve "sem informação" para material que não existe, e a tela só avisa quando sabe o disponível. É o mesmo caminho da "latinha" de 23/11 (v266), que só tratou maiúsculas e minúsculas de um nome que já existia.

Agora, ao salvar a venda (tela e servidor, `matchMaterials` em `sale-order.ts`):

- material igual a um do cadastro, mudando só maiúsculas, acentos ou espaços, é gravado com o nome do cadastro ("inox 304" vira "INOX 304");
- material que não está no cadastro é recusado: 'O material "inox" da linha 1 não está no cadastro. Escolha um material da lista ou cadastre-o antes em Estoque → Novo material.';
- item que já estava salvo na venda continua aceito, para não travar a edição de venda antiga com nome de material renomeado (V0016 com LATINHA);
- o cadastro é `erp/metais` mais as chaves de `erp/estoque`, menos os excluídos (`erp/estoqueDeleted`). É o mesmo cadastro que a tela usa e a mesma regra do Lançamento rápido.

Para acertar a V0042: abrir a venda, trocar o material da linha para o inox certo e salvar. Depois disso a linha "inox" do Estoque fica sem movimento e pode ser excluída. Enquanto ela estiver no cadastro, a venda aceita "inox".

Testes:

- `test/sales-web.test.js` (regra);
- `test/sale-registry.test.js` (servidor: recusa, grafia do cadastro, excluído, item antigo);
- teste de tela com a cópia da produção: "inox" é recusado sem chamar o servidor; "inox 304" é gravado como "INOX 304" e nenhum material novo é criado.

Visto e não mudado nesta varredura (cópia de 11/12, 15:12):

- **V0044 e V0045 (CRONIMET)** ficaram com data da venda 11/12, mas os recebimentos são de 23/11 a 01/12. Na ficha, entre 25/11 e 11/12, a CRONIMET aparece como "você deve" (até R$ 138.542,00); o saldo final (R$ 77.342,00) está certo. Nas outras três vendas lançadas na mesma hora a Elaine trocou a data. É jeito de usar: abrir a venda, mudar a Data para o dia da entrega e salvar. São as únicas vendas com recebimento antes da data da venda.
- **V0031** foi reaberta e paga às 13:06–13:10, antes de a v317 entrar no ar (13:42). As 5 parcelas continuam com 11/12 e sem entrada no banco. Repetir "↩ Reabrir" e "✔ Pago" com a v317.
- **LATASA NF 7358** (R$ 249.000,00 e complementar R$ 31.492,83): baixadas às 12:57, antes da v317, sem forma e sem conta. Ficaram com 11/12 e sem entrada no banco. Para acertar: "↩ Reabrir", ✏️ editar, colocar na parcela a Data em que o dinheiro entrou, Forma PIX e a Conta (as outras vendas da LATASA entraram no itau manuela), salvar e "✔ Pago". Simulado com a cópia: a conta fica recebida na data da parcela e a entrada vai para o banco escolhido.
- As vendas da CRONIMET pagas depois da v317 (V0042 a V0046) entraram no banco com a data de cada parcela.
- A Thais lançou a mesma compra do VICTOR duas vezes (T3472 e T3478) e excluiu a primeira. A T3444 (ADRIANA) teve o uso do adiantamento desfeito e refeito com o total novo, e o adiantamento fechou certo.
- As contas de ajuste de compra (`CP-AJUSTE-…`) gravam datas em AAAA-MM-DD, e as outras contas da compra em DD/MM/AAAA. Contas a Pagar, Fluxo de caixa e a ficha do fornecedor leem os dois formatos.
- Notinhas (332), fichas de fornecedor (257), fichas de cliente (36), extrato x contas a pagar e a receber e as 45 abas sem diferença ou erro.

## Data de cheque com ano digitado errado era aceita (11/12/2026, v318)

O cheque nº 850220 (R$ 4.000, "farpex → CICLO", adiantamento ADTMWKNSY9S7B746EA9 de 17/11) ficou com "bom para" 06/09/0202. Em Cheques a compensar ele aparece como vencido há quase dois mil anos. É o único caso no sistema inteiro. Todos os outros cheques desse adiantamento vencem em setembro de 2026, então o certo deve ser 06/09/2026.

Causa: o campo de data aceita o ano digitado pela metade (digitar "202" no ano vira 0202). O servidor só conferia se a data existe no calendário.

Agora data com ano fora de 2000 a 2099 é recusada. A mensagem diz qual cheque e qual data, por exemplo: 'O "bom para" do cheque nº 850220 está com o ano 0202. Confira a data.' Isso vale para:

- **Adiantamento** (`isoDate` em `advance-rules.ts`): data do adiantamento, emissão e "bom para" de cada cheque, tanto no lançamento quanto em "Corrigir cheques". As duas telas marcam o campo em vermelho antes de mandar ao servidor.
- **Controle de cheques** (`cleanCheque`): emissão, vencimento e compensação.
- **Cheques de fornecedor** (`cleanPatch`): "bom para", data e compensação.

A conferência fica num só lugar: `plausibleYear` em `server/shared/domain/dates.ts`.

Para acertar o cheque existente: em Adiantamentos, CICLO, adiantamento de 17/11, "Corrigir cheques", e trocar o "bom para" do nº 850220 para 06/09/2026. Como o adiantamento já foi usado em compra, a tela deixa corrigir datas, mas não valores.

Testes: `test/advance-cheque-edit.test.js`.

Visto e não mudado nesta varredura (cópia de 11/12, 13:45):

- Vendas: os 33 pedidos fecham (itens, desconto, acréscimo, contas a receber, recebido + pendente). As duas fichas do cliente (Resumo e Ficha financeira) dão o mesmo saldo nos 36 clientes.
- O status gravado das quatro vendas da LATASA (NF 7269 e 7321) continua "A prazo" depois de receber em Contas a Receber. Nenhuma tela usa esse campo: o Histórico, o pedido impresso e a ficha calculam pela conta a receber.
- A venda aceita cliente digitado fora do cadastro ("coper" V0018, "HEADER", "neguinho sp", "lucas pereira"). A ficha mostra esses nomes como "Histórico sem cadastro". Perguntar se "coper" é o COPPER.
- O Fluxo de caixa ainda conta a parcela de venda em Permuta como entrada (V0019, R$ 13.612,50 em novembro), mas não conta a permuta da compra. Isso continua para decidir com a cliente (ver v295).
- Almoxarifado: a sequência de saldo de cada item fecha desde a v305. As quebras do SPRAY PRETO (23/11 e 03/12) e do SAPATAO 36 (20/11) são de antes da correção.
- Extrato, contas a pagar avulsas, despesas do grupo, cheques x adiantamentos, vales, agenda e ponto (RHID) sem diferença. Os 21 vencimentos até 2028 são o plano de saúde em 24 parcelas.

## Venda recebida ficava com a data de hoje e sem entrada no banco (11/12/2026, v317)

A Elaine lançou na venda V0031 (MOISES, R$ 220.267,68) cinco parcelas PIX com Data 02/12/2026 e conta "terceiros". A ficha do cliente mostrou os cinco recebimentos em 11/12/2026.

O que aconteceu, pelo registro das operações (`salesOperations`):

- 13:06:26: salvou a venda com as cinco parcelas pendentes, Data 02/12;
- 13:06:34: clicou em "✔ Pago" no Histórico;
- 13:08:24: reabriu;
- 13:10:03: clicou em "✔ Pago" de novo.

**Causas.**

- O "✔ Pago" (`mark-paid`) gravava a data de hoje como data do recebimento (`dataReceb`), sem olhar a Data da parcela. A ficha do cliente usa `dataReceb`.
- O "✔ Pago" não lançava a entrada no banco, mesmo com conta escolhida na parcela. Nenhuma das cinco parcelas tem `movBancoId`, e "terceiros" (BC-015) não recebeu entrada. Ao reabrir, o aviso dizia que o valor "continua lançado no banco", o que não era verdade.
- No formulário, a caixa "Recebido" também ignorava a Data da parcela: usava a data da venda numa venda nova e a data de hoje ao editar.

**Agora** (`receivedOn`, em `server/modules/sales/domain/sale-order.ts`):

- A parcela recebida fica com a própria Data. Se a Data ainda não chegou, fica com hoje.
- Vale tanto para a caixa "Recebido" do formulário quanto para o "✔ Pago".
- O "✔ Pago" lança a entrada (`LB-VD-…`, ligada por `movBancoId`) na conta da parcela, com a mesma data. Se a parcela não tem código de conta, procura a conta pelo nome. O "↩ Reabrir" desfaz essa entrada.
- Parcela sem conta, em dinheiro, a prazo ou permuta continua sem entrada no banco.
- A data de corte de `legacyRepairs/bankMovement` continua valendo.
- A confirmação do "✔ Pago" mostra as datas e os bancos antes de gravar. Ela também avisa: "Se recebeu em outro dia, cancele, edite a venda e mude a Data da parcela."
- O texto de ajuda do formulário diz que a Data da parcela vira a data do recebimento.

**Como acertar a V0031** (sem mexer no banco de dados pela manutenção):

1. No Histórico de vendas, "↩ Reabrir". O aviso de "continua lançado no banco" aparece mais uma vez para essas cinco parcelas e pode ser ignorado, porque o lançamento nunca existiu.
2. "✔ Pago". A confirmação mostra 02/12/2026 e "terceiros".

Simulado com a cópia de produção: as cinco parcelas ficam com 02/12/2026 e "terceiros" recebe cinco entradas de 02/12, que somam R$ 220.267,68.

Também na mesma hora: a Elaine deu "✔ Pago" nas vendas da LATASA NF 7358, com Data das parcelas 04/12, 07/12 e 24/12, sem conta. Elas ficaram com 11/12. Com a v317, as duas primeiras ficariam com 04/12 e 07/12. Se a LATASA pagou tudo em 11/12, está certo como está; se pagou em cada data, é reabrir e dar "✔ Pago" de novo.

Testes: `test/sale-registry.test.js` (data da parcela no formulário, em venda nova e na edição; "✔ Pago" com data e banco; conta pelo nome; data de corte) e `test/legacy-sale-mark-paid-confirm.test.js`.

## Painel dizia que todos os fornecedores estavam sem entrega; ficha contava pagamento de outro cadastro com o mesmo nome (11/12/2026, v316)

Varredura com a cópia da produção de 11/12, só leitura, rodando as telas de verdade no simulador. Bateram com os dados:

- compra x contas a pagar x adiantamentos x extrato;
- cheques x adiantamentos;
- vendas x contas a receber;
- as 320 notinhas (total, pago, saldo a pagar e saldo devedor do fornecedor);
- o estoque (entradas e saídas iguais às compras e vendas);
- 256 das 257 fichas de fornecedor.

As 45 abas abriram sem erro de JavaScript e sem "NaN" ou "undefined". A única compra com status errado é a T2858, um dos seis casos da v314; ela se corrige no próximo pagamento.

**Painel.** O aviso "fornecedor(es) sem entrega há mais de 30 dias" mostrava 257, que é o total de fornecedores ativos. `calcFornInativos` lia a data da compra como DD/MM/AAAA, mas as compras feitas pelo servidor gravam AAAA-MM-DD. Sem conseguir ler nenhuma data, contava todo fornecedor como "sem entrega registrada". Agora lê os dois formatos (`_fmtDataBR`). Com a cópia de 11/12 o aviso cai para 123, todos fornecedores cadastrados que não entregaram nada desde o início do sistema. Nenhum aparece como "mais de 30 dias", porque o sistema tem 32 dias de uso e as compras começaram depois.

**Ficha do fornecedor.** Existem dois cadastros ativos "MAICON DO CARMO": F696, sem CPF, e F697, com CPF, ambos criados em 01/12. A ficha da F697 mostrava "Fornecedor deve R$ 1.140,30" sem ter compra nem adiantamento. Causa: os pagamentos de Contas a Pagar entravam na ficha quando a compra era do mesmo código **ou do mesmo nome**. O pagamento da T2035, que é da F696, aparecia também na F697. Agora vale a mesma regra das compras (`_ticketDoForn`): com código na compra, só o código decide; o nome, incluindo os nomes anteriores, só vale para compra antiga sem código. É o único caso hoje, porque nos outros nomes repetidos um dos cadastros está excluído. Os seis códigos repetidos com a mesma pessoa (F001, F010, F017, F024, F043 e F253) não são afetados, porque o código é o mesmo.

Para o escritório: o cadastro certo da MAICON é um só. O ideal é pôr o CPF na F696, que tem a compra, e excluir a F697, que não tem nenhum movimento.

Visto e não mudado:

- A Thais costuma lançar a compra sem marcar o adiantamento e usar depois. Em 36 dos 106 "Adiantamento usado após o fechamento", o adiantamento já existia na hora do lançamento. O formulário mostra todos os adiantamentos pendentes (conferido nos 26 fornecedores que têm algum), mas eles vêm desmarcados. É jeito de usar.
- Na T3160, a redução de R$ 160,70 voltou sozinha para o adiantamento. A Thais tirou e recolocou os adiantamentos e desfez a compensação para subir R$ 21,50. O sistema aceitaria só a diferença.
- Os dois adiantamentos de R$ 70.000 do MOACIR (10/12, conta "terceiros") foram dois formulários separados, com 46 segundos de diferença. Repetem o PIX dividido de 25/11.
- `CP-AJUSTE` grava vencimento AAAA-MM-DD. A tela de Contas a Pagar lê os dois formatos.
- O histórico (`erp/historico`) de quem não tem a aba Compras não é gravado. A sincronização filtra pela permissão, sem aviso nenhum.

Testes: `test/legacy-dashboard-and-ledger-supplier-match.test.js`.

## Cheques de terceiro num cartão só; cheque da empresa em banco de terceiro é recusado (11/12/2026, v315)

Queixa de 11/12: "não está certo ainda" e "cada vez que a Thais lança cheques de terceiros aparece um novo banco em cima". Leitura da produção, só leitura, cópia de 11/12:

- Os cartões do Controle de cheques vêm de três lugares: as contas de Bancos (menos aplicação e caixa), o banco de terceiro da configuração ("Cheque de Terceiro") e cada nome de banco digitado num cheque. Os cheques de terceiro estavam com quatro nomes: "terceiros", "cheque terceiros", "caixa" e "Cheque de Terceiro". Cada nome virava um cartão.
- Dos 199 cheques, 163 estão com o tipo "Cheque" (cheque da empresa), mas 96 em "cheque terceiros", 51 em "terceiros" e 16 em "caixa", com emitente farpex e outros. São cheques de terceiro lançados como cheque da empresa (ver v311).
- Os 140 avisos de "Atenções da numeração" vinham todos desses grupos de terceiro. Os bancos da empresa (Sicredi Mabor, Viacred Ailos Gratus) não têm nenhuma lacuna.
- Nenhum tipo foi trocado em "Corrigir cheques" desde a v311. A única correção salva (SERJAO, 09/12) trocou só o nome do banco. Trocar o nome do banco não muda o tipo.

O que mudou:

- **Tela (Controle de cheques).** Um só cartão para cheque de terceiro, com o nome da configuração. Entra nele todo cheque com tipo "Cheque de Terceiro" ou com "terceiro" no nome do banco (sem acento e sem maiúscula). Os outros nomes de terceiro saem dos cartões e do filtro de banco. Filtrar por um deles mostra o mesmo grupo. O cheque de terceiro digitado no banco "caixa" vai para o cartão de terceiro, não para o "caixa". O depósito em lote do cartão de terceiro pega todos eles.
- **Compensar.** Antes, compensar um cheque com banco "terceiros" e tipo "Cheque" lançava uma saída na conta de mesmo nome (BC-015, a de PIX de terceiros); com "cheque terceiros", na BC-016. Na cópia de 11/12 nenhum foi compensado assim: os 163 estão "A compensar". Agora cheque com "terceiro" no nome do banco nunca tira saldo de conta, como o de tipo "Cheque de Terceiro" (`chequeAutoDebit` no servidor, `autoDebit` na tela). A confirmação e o aviso da remessa só dizem "sai do saldo do banco" quando sai de fato.
- **Numeração.** "Atenções da numeração" e o aviso ao digitar o número contam só cheque da empresa. Cheques de terceiro são de talões de outras pessoas: número repetido ou faltando não é erro. Pela regra da cliente (10/11), só não pode repetir o mesmo banco com o mesmo número, e banco genérico de terceiro não conta.
- **Lançar ou corrigir cheque da empresa com banco de terceiro.** Com o tipo "Cheque" e um banco com "terceiro" no nome, a tela não salva. Ela marca o campo "Tipo do cheque" em vermelho e diz qual cheque está no banco de terceiro e que é preciso trocar o tipo. Vale no formulário do adiantamento e em "Corrigir cheques". O servidor recusa do mesmo jeito (`THIRD_PARTY_BANK_ON_COMPANY_CHEQUE`), no lançamento e na correção. Foi o que aconteceu com a ADRIANA em 09/12: banco "Cheque de Terceiro" com tipo "Cheque".

Nenhum dado foi alterado. Para os cheques de terceiro saírem de "Cheques a compensar" como cheque da empresa, o escritório precisa trocar o tipo em cada adiantamento. Abra "Corrigir cheques" e troque "Tipo do cheque" para "Cheque de terceiro"; o banco não precisa mudar. Na simulação com a cópia de 11/12, a troca passa em todos os adiantamentos de terceiro. A exceção é o SERJAO ADTMX7O06EH5CEEAAFF, em que o cheque nº 5 está sem emitente. A tela marca esse campo.

Adiantamentos a trocar: ADRIANA F006 (ADTMX4OH4P08DCB71EA, ADTMX7L1UIYD26AC307, ADTMXHHON6M6CC3B3F8), SERJAO F243 (ADTMWM3XD6170F55C97, ADTMX7O06EH5CEEAAFF), ALAN CACHIMBO F311 (ADTMWULB5CDEC15B225, ADTMWXRYU7R60C22C5F, ADTMX680YDD8EB99C02), FERRO VELHO BOA VISTA F611 (ADTMX4NZAPJ2C3FD975) e CICLO F619 (ADTMWKNSY9S7B746EA9, ADTMX4O6YMRC828753D, ADTMX7LF1Y967F5E425). Não trocar ELETRO MW F283, FERRO VELHO F611 de 19/11 nem FELIPE AF F632: são cheques da empresa, com número em sequência e banco da empresa.

As contas "terceiros" (BC-015, 140 movimentos de PIX) e "caixa" (BC-014, 4 movimentos) continuam: têm movimento. A "cheque terceiros" (BC-016) não tem movimento. Depois da troca, pode ser excluída em Bancos se o escritório quiser.

Testes: `test/cheque-control-web.test.js`, `test/advance-cheque-edit.test.js`, `test/advance-banks-atomicity.test.js` e `test/bank-ledger-registry.test.js`.

## Compra paga em parte voltava para "Pendente" ao salvar a edição; canhoto antigo com adiantamento já abatido (09/12/2026, v314)

**Status da compra.** Seis compras do servidor estavam "Pendente" com parte já abatida por adiantamento em Contas a Pagar: T2492 (FERRO VELHO BOA VISTA), T2568 (RONALDO SANGALETTI), T2858 (HUMBERTO MESCH), T2957 (EDUARDO FAGUNDES DA VEIGA), T2963 (GLOBAL) e T2996 (BRUNO SUCATAS). Leitura da produção, só leitura: em todas, o Histórico mostra "Adiantamento usado" (a compra ficou "Parcial") e, segundos ou minutos depois, um novo "Pedido editado" que gravou "Pendente" com o saldo já reduzido. Os valores estavam certos; só o status estava errado.

Causa: os dois caminhos de salvar a edição calculavam o status só pelo saldo (`saldo > 0` → "Pendente"):

- a tela (`saveEditedTicket`), usada quando o valor não muda (observação, data, ordem de compra);
- o servidor (`assemble` em `purchase-edit.ts`), usado quando o valor muda.

Agora, com saldo maior que zero, a compra fica "Parcial" se já estava "Parcial" ou se alguma conta dela em Contas a Pagar tem pagamento ou compensação (`valorPago`, `adtCompensado` ou `pagamentos[].valor`/`adt`). A regra (`openPurchaseStatus`) vale também para "Tirar adiantamento": antes ele só contava pagamento em dinheiro e marcava "Pendente" quando a compra tinha só compensação por adiantamento. Conferido com a cópia da produção: a regra concorda com todas as compras do servidor, menos essas seis. Elas se corrigem na próxima edição ou no próximo pagamento; nenhum dado foi alterado.

Onde aparecia: o selo de status na Ficha do fornecedor e no Histórico de compras. Saldo, contas e adiantamentos não foram afetados.

**Canhoto antigo.** "Ver Recibo", a impressão do canhoto e a mensagem de WhatsApp listavam "Adiantamento não quitado" a partir da foto do fechamento (`reciboFinanceiro.adiantamentos[].valorPendente`), como a notinha antes da v313. Agora cada linha usa o adiantamento atual do fornecedor (`ADT_POR_FORN`): some se ele foi quitado ou excluído e mostra o que sobra hoje, nunca mais que a foto. Sem a lista de adiantamentos, a linha não aparece.

Testes: `test/purchase-edit-keeps-partial-status.test.js` e `test/legacy-receipt-pending-advance.test.js`.

## Notinha: saldo devedor do fornecedor vinha da foto do fechamento (09/12/2026, v313)

A notinha T3062 (SAMOEL EVANGELISTA FILHO, F661) mostrava "Saldo devedor do fornecedor (adiantamento não utilizado...) R$ 250.000,00", mas o fornecedor não tinha nenhum adiantamento pendente. Leitura da produção, só leitura, com horário de Brasília:
- 08/12, 10:29: lançado o adiantamento ADTMXEQJYCT9AD7BA98, de R$ 100.000 (Sicredi).
- 09/12: a T3062 foi fechada usando três adiantamentos: 50.000 e 100.000, de 03/12, e 42.446 do de 08/12.
- 13:31: os três foram desvinculados da compra (`detach-advance`). O recibo (`reciboFinanceiro.adiantamentos`) ficou com os três com `valorAplicado: 0` e `valorPendente` igual ao valor inteiro: 50.000 + 100.000 + 100.000.
- 13:31:49: o adiantamento de 08/12 foi excluído, junto com a saída no banco.
- 13:32 a 13:36: os de 50.000 e 100.000 foram abatidos em Contas a Pagar (`CP-AJUSTE-T3062`, `adtUsos`) e ficaram "Quitado".

Os números da compra estavam certos: 192.446 − 150.000 = 42.446 a pagar. O erro era só da linha. `supplierUnappliedAdvance` somava os adiantamentos "Pendente" do fornecedor. Quando não havia nenhum, usava a soma de `valorPendente` do recibo, uma foto do momento em que a compra foi fechada ou desvinculada. Essa foto não sabe dos abatimentos feitos depois nem das exclusões.

Agora a linha usa só a lista atual de adiantamentos do fornecedor (`ADT_POR_FORN`). Sem adiantamento pendente, ou sem acesso à lista, a linha não aparece. Quem tem compras mas não lê adiantamentos (hoje, só a Marlene) também cairia na foto. Para essa pessoa, a linha só aparece quando a tela recebeu a lista do servidor ao lançar ou editar a compra.

Ficou como estava: o canhoto antigo ("Ver Recibo", impressão do canhoto e mensagem de WhatsApp) continua listando "Adiantamento não quitado" a partir da mesma foto.

Teste: `test/purchase-order-print.test.js`. Com os dados reais da T3062, o código antigo gera os R$ 250.000 do PDF da cliente, e o novo gera a mesma notinha sem essa linha.

## Corrigir cheques: aviso diz qual cheque falta corrigir (09/12/2026, v312)

Em 09/12 o escritório disse que não conseguia trocar os cheques já lançados para "Cheque de terceiro". Leitura da produção, só leitura:
- Todos os usuários do escritório têm `canFinance` e `canAdvances`, então não era permissão.
- Às 10:24 a Elaine gravou "Corrigir cheques" no adiantamento ADTMX7O06EH5CEEAAFF (SERJAO, 32 cheques). Ela só trocou o banco dos cheques de "terceiros" para "cheque terceiros". O tipo continuou "Cheque".
- Nesse adiantamento, o cheque nº 5 (R$ 6.328,00, 9ª linha) está sem emitente. Os outros 10 adiantamentos em "Cheque" com banco "terceiros", "cheque terceiros" ou "caixa" passam na conferência da troca.

No simulador, com a cópia da produção, escolher "Cheque de terceiro" nesse adiantamento e salvar mostrava "Confira a linha 9: banco, número (só letras e números), valor, emissão e emitente." A tabela não numera as linhas e a janela abre rolada para o fim, com a linha 9 fora da vista e nada destacado. Todos os cheques visíveis aparecem completos, então a pessoa não tem como achar o erro.

Agora, ao salvar:
- `_adtChequeFalhas` aponta cada cheque com problema e qual campo falta.
- A mensagem diz o número e o valor do cheque e o que fazer, por exemplo: "Cheque nº 5 de R$ 6.328,00: preencha o emitente (cheque de terceiro precisa do emitente). O campo está marcado em vermelho." (`_adtChequeFalhaTexto`).
- Os campos com problema ficam com borda vermelha, a janela rola até o primeiro e o cursor fica nele. A borda some quando a pessoa digita no campo.

A regra não mudou: cheque de terceiro continua exigindo emitente.

Teste: `test/advance-cheque-edit.test.js`. No simulador, com a cópia da produção do SERJAO, a correção gravou os 32 cheques como "Cheque de Terceiro" depois de preencher o emitente do nº 5.

## Corrigir cheques: limite do envio e troca de tipo (04/12/2026, v311)

Em 03/12 o escritório tentou corrigir adiantamentos com muitos cheques e recebeu "Corpo da requisição excede o limite permitido". São dois problemas:

**1. Limite do envio.** `POST /api/finance/advance-change` aceitava 8 KB, mas o lançamento (`/api/finance/advances`) aceita 64 KB e até 200 cheques. Além disso, a tela mandava em `expected` o adiantamento inteiro, com `chequeIds` e `chequeFingerprints`, e o servidor só confere 10 campos. Com uns 25 cheques ou mais, a correção era recusada.
- O limite passou para 64 KB.
- `_adtPedidoCompacto` manda em `expected` só os campos que o servidor confere.
- Uma correção de 31 cheques passou de mais de 8 KB para 4,7 KB.

**2. Tipo errado sem conserto.** Leitura da produção em 03/12, só leitura: 139 cheques emitidos por "farpex", em 6 adiantamentos e cerca de R$ 484 mil, foram lançados como "Cheque" (cheque da empresa) em vez de "Cheque de Terceiro":
- ADRIANA DA SILVA (F006);
- CICLO (F619), dois adiantamentos;
- ALAN CACHIMBO (F311);
- SERJAO (F243);
- FERRO VELHO BOA VISTA (F611).

Para contornar, foram criadas as contas bancárias "terceiros" e "cheque terceiros". Ao compensar, cheque da empresa gera saída no banco (`chequeAutoDebit`), e cheque de terceiro não gera. Nenhum desses cheques estava compensado e não havia saída no extrato. Três desses adiantamentos já tinham sido usados em compra, então não dava para excluir e lançar de novo.

Agora a janela "Corrigir cheques" tem o campo **Tipo do cheque**, e a ação `cheques` aceita `forma` com "Cheque" ou "Cheque de Terceiro":
- A troca muda `forma` do adiantamento e `tipoCheque` de cada cheque.
- Vale também para adiantamento já usado em compra, porque não mexe em valor.
- É recusada se algum cheque do adiantamento já foi compensado: é preciso reabrir o cheque antes, para a saída do banco sair junto.
- Para "Cheque de Terceiro", o emitente de cada cheque continua obrigatório.

Teste: `test/advance-cheque-edit.test.js`.

## Cadastro de funcionários entre dois computadores (04/12/2026, v310)

O cadastro de funcionários (`erp/funcEdit`) era gravado inteiro a cada alteração. Enquanto alguém tem uma janela aberta, a tela não recebe as mudanças de outro computador. Por isso dava para perder edições:
1. O computador A muda o PIX de um funcionário e salva.
2. O computador B, com a edição de outro funcionário aberta, salva depois.
3. A gravação de B leva a lista velha, e o PIX volta ao antigo na nuvem.

O computador A continuava mostrando o PIX novo, porque a junção ao reler escolhia o registro mais novo só na tela dele e não reenviava. Os outros computadores viam o antigo. Funcionário excluído também voltava: a junção ao reler apagava a lista local de exclusões e devolvia o funcionário para a nuvem. Os dois casos foram reproduzidos no simulador com o código publicado na v309.

Agora:
- **Gravação:** a lista vai por transação. Só os funcionários alterados neste computador são gravados sobre o que está na nuvem. Se a nuvem tem versão mais nova (`_upd` maior), ela é mantida. O resto da gravação segue mesmo se a lista de funcionários falhar, e o erro aparece para tentar de novo.
- **Exclusão:** grava a marca `erp/funcEditDel/<matrícula>` com a hora. Ao reler, o funcionário marcado não volta, a não ser que tenha sido editado depois da exclusão.
- **Ao reler:** em empate, vale a versão da nuvem. O computador só reenvia quando tem edição mais nova que a da nuvem ou um cadastro que a nuvem não tem.
- **Hora da alteração:** salvar datas do contrato e enviar, excluir ou renomear documento passam a marcar `_upd` no funcionário.
- **Editar:** a edição acha o funcionário pela matrícula, não pela posição na lista.
- **Aviso aos outros computadores:** quando só a lista de funcionários mudou, o `_ts` é gravado do mesmo jeito.

Computador que ainda não recarregou a página continua gravando a lista inteira até recarregar. Teste: `test/employee-list-lost-update.test.js`.

## Número de venda repetido (04/12/2026, v309)

O escritório passou a digitar o número da nota no número da venda ("venda nf 7358", "complementar nf 7269"). O servidor aceitava qualquer número digitado sem ver se já existia. Adiantamentos e cheques usados numa venda são ligados pelo número dela (`usos[].venda`, `vinculo`). Com duas vendas de mesmo número, excluir uma delas devolvia os abatimentos das duas. Na produção ainda não há número repetido.

Agora `saveSale` recusa, com "Já existe outra venda com o número X (cliente). Use outro número.":
- número digitado igual ao de outra venda, sem diferenciar maiúscula e espaços;
- edição que troca o número por um que já existe.

Venda antiga editada sem mudar o número continua salvando. O número automático (V0001…) pula um número que alguém tenha digitado à mão.

Teste: `test/customer-name-variants.test.js`.

## Permuta paga em Contas a Pagar entra no saldo de permuta; venda consulta o servidor (03/12/2026, v308)

A v307 contava a permuta das compras só pelas parcelas "Permuta" da compra. A permuta paga direto em Contas a Pagar (baixa com "Permuta", v295) não aparece nas parcelas e ficava de fora. Na produção isso aparece no Lucas: a venda V0019 é Permuta (R$ 13.612,50), mas a compra T1735 foi fechada com **desconto** de R$ 13.612,50, e não com permuta. Pela v307, o Lucas "devia" R$ 13.612,50 em material.

Agora o servidor (`readBarterBalance`) lê as contas a pagar e soma os pagamentos com `permuta: true` de cada conta, achando o fornecedor pela compra da conta (ou pelo `cred`). Isso cobre os dois caminhos sem contar duas vezes, porque a parcela Permuta da compra também gera esse pagamento (`settleBarterPayable`). Permuta desfeita em Contas a Pagar sai da conta, contas excluídas não entram, e na edição de uma compra a permuta dela mesma não conta. A venda passou a consultar o mesmo saldo no servidor (`port.barterBalance` → `_permutaSaldo`), em vez de calcular com as compras carregadas na tela.

Dado a corrigir (cliente): T1735 do Lucas. Zerar o desconto (a compra está quitada, então a diferença vira uma conta em Contas a Pagar) e dar baixa nessa conta com "Permuta". Até lá, a ficha do Lucas mostra "Permuta pendente: R$ 13.612,50".

## Permuta nos dois sentidos: venda primeiro, material depois (03/12/2026, v307)

Pedido da cliente: o Rafa vende material e o cliente fica de trazer outro material depois, para abater. Na compra seguinte dessa pessoa, o sistema deveria lembrar que ela deve aquele valor em material, e a ficha do cliente deveria mostrar a pendência. A v303 só cobria o caminho contrário (compra em permuta → venda).

**Saldo de permuta por pessoa** (`barterBalance`, mesmo nome no cadastro de cliente e de fornecedor):
- comprado = parcelas Permuta das compras da pessoa, até o que a compra tem quitado;
- vendido = contas a receber da pessoa com forma Permuta;
- crédito = adiantamentos de cliente em Permuta;
- **a favor dela** = comprado − vendido − crédito: aparece na venda para abater (como na v303);
- **ela deve** = vendido − comprado: aparece na compra para abater e nas fichas do cliente.

**Onde aparece:**
- **Compra:** "Fulano deve R$ X em permuta (venda V…): material que ficou de trazer", com o botão "Usar R$ Y em permuta". O botão lança uma parcela Permuta e deixa o resto a pagar, descontando de trás para frente se houver várias parcelas.
- **Ficha do Cliente** (Comercial) e **Ficha Financeira** (Clientes): "Permuta pendente: Fulano deve R$ X em material (venda V…)" ou "Permuta a favor do cliente".
- O saldo vem do servidor (`GET /api/finance/barter-balance?name=`), para quem lança compra sem acesso a vendas, ou o contrário, ver o número certo. Permissão: compras, vendas, financeiro, clientes, fornecedores, contas a receber ou a pagar. Compras e contas excluídas não entram. Na edição de uma compra ou venda, a permuta dela mesma não conta.

Para funcionar, a venda que vai ser paga com material precisa ter a parcela na forma **Permuta**, e não "A prazo".

Simulador: venda V0040 de R$ 5.000,00 em permuta; a ficha mostra a pendência; a compra seguinte do mesmo nome mostra o aviso; o botão lança Permuta R$ 5.000,00 + R$ 3.000,00 a pagar; a compra é gravada e a pendência some. Testes: `test/sale-purchase-barter.test.js` e a rota no contrato.

## Documento de funcionário enviado durante uma releitura (03/12/2026, v306)

Procurei, depois da v305, outras funções que guardam um registro, esperam (`await`) e depois mudam e salvam esse registro, em dados que o navegador grava. Achei mais uma: `fdAdicionarDoc` guardava o funcionário antes de enviar o arquivo, que leva segundos, e no fim acrescentava o documento nesse objeto. Se a lista de funcionários fosse relida durante o envio, o arquivo ficava em `erp/funcDocs`, mas não entrava na lista de documentos do funcionário. Agora acha o funcionário de novo pela matrícula depois do envio. Na produção ainda não há documento de funcionário anexado. Excluir despesa, excluir contrato e salvar contrato já estavam certos.

Ponto conhecido, sem correção agora: `funcEdit` (cadastro de funcionários) é gravado como uma lista inteira pelo computador que editou. Se dois computadores editam funcionários diferentes quase ao mesmo tempo, o segundo envia a versão antiga do funcionário que o primeiro mudou. Ao carregar, vence a versão com `_upd` mais novo, e a mudança volta quando o primeiro computador salva de novo. Gravar funcionário por funcionário, como os outros cadastros, resolve de vez.

## Almoxarifado: releitura no meio da saída devolvia a quantidade velha (03/12/2026, v305)

**Produção, SPRAY PRETO, 03/12 07:16:** a saída de 2 passou pela transação nova (39 → 37, com `itemId`), mas a nuvem voltou a 39 logo depois. Causa, um erro da v302: `_alxQtdNaNuvem` guardava o item antes de esperar (`__erpSalvarAgora` e a transação). Depois de cada gravação, a sincronização agenda uma releitura completa (`_fbAgendarSyncCompletoDeferido`), que troca os itens da lista por cópias novas da nuvem. Quando essa releitura terminava no meio da saída, a quantidade nova ia para o item antigo, já fora da lista, e era ele que ficava marcado como enviado. A cópia da lista, ainda com 39, ficava diferente do marcado e era regravada. No simulador, forçando a releitura durante a transação, a nuvem ia a 37 e voltava a 39 em segundos.

**Agora:**
- a quantidade da transação vai para o item que está na lista naquele momento, achado pelo código, e é esse item que fica marcado como enviado;
- excluir movimento, editar retirada e editar entrega de EPI acham de novo, pelo código, o movimento e a entrega depois da espera;
- a edição do item acha o item pelo código se a lista foi relida, em vez de recusar.

Simulador: saída e exclusão com releitura forçada no meio, e os cenários de dois computadores da v302. Teste: `test/almoxarifado-stock-atomic.test.js`.

Dado para a cliente contar: SPRAY PRETO mostra 39. Pelas saídas lançadas seria 37, e 33 se a saída de 4 de 23/11 saiu mesmo.

## Compra com meio centavo não salvava; permuta da compra na venda; débito avulso na ficha do cliente (02/12/2026, v303)

**"Valor financeiro inválido" ao editar compra (T2214 GILBERTO ZIMMER, T1954 GAUCHO).** A tela gravava o total de cada item sem arredondar (`total: quantidade*preço`): 2.242,5 kg × R$ 17,15 = R$ 38.458,875. Ao criar, o servidor arredondava só o total da compra e guardava os itens como vieram. Depois, a edição conferia os itens já gravados com a regra de no máximo duas casas (`cash`) e recusava qualquer alteração na compra. Agora:
- a criação grava o total de cada item arredondado em centavos;
- a edição lê valores já gravados com arredondamento (`storedCents`), então as compras antigas voltam a aceitar edição;
- a tela arredonda cada item e soma os itens arredondados, igual ao servidor. Antes, com vários itens de meio centavo, a soma da tela podia passar 1 centavo da do servidor e dar "não corresponde aos materiais".

**Permuta da compra aparece na venda (EVANDRO, compra T2166).** O escritório quitou a compra T2166 em permuta esperando que a venda para o EVANDRO mostrasse o valor para abater, e não mostrava. Agora a venda soma as parcelas "Permuta" das compras do fornecedor com o mesmo nome do cliente (`purchaseBarterAvailable`) e desconta:
- as parcelas "Permuta" que o cliente já tem em vendas, inclusive pendentes (ex.: V0024 da BERTA abateu a T1570, por isso a BERTA não aparece);
- o crédito em permuta lançado à mão no Adiantamento de Cliente.

A permuta de cada compra conta só até o que a compra tem quitado (total menos saldo a pagar): permuta desfeita em Contas a Pagar deixa de aparecer (v304). Se sobra valor, aparece "EVANDRO tem R$ 2.620,00 de permuta da compra T2166 para abater nesta venda" com o botão "Usar R$ X em permuta". O botão lança uma parcela "Permuta" recebida com a observação "Permuta da compra T2166" e deixa o resto em outra parcela, descontando de trás para frente se houver várias (`addBarterInstallment`). Nada novo é gravado fora da venda: usar a permuta é a própria parcela, e excluir a venda devolve a permuta. O nome precisa ser o mesmo nos dois cadastros (comparação sem maiúscula, acento e espaços).

**Ficha da tela Clientes, "Novo lançamento".** Só havia débito como "Entrega de metal" (pede material e baixa estoque) ou "Cheque devolvido". Para registrar dívida antiga do EVANDRO, a Elaine usou "Cheque devolvido" (R$ 5.945,00 e R$ 11.385,00), e a ficha mostra "CH DEVOL.". Novo tipo **"Saldo anterior / débito avulso (débito)"**: sem campos de cheque, sem estoque, com histórico padrão "Saldo anterior / débito". Os lançamentos já feitos podem ser editados e trocados de tipo.

Não são defeito, e a explicação foi para a cliente: a compra não "puxa" o saldo anterior do fornecedor (FABIO/ANDRESSA, SERJÃO) nem a venda "puxa" a dívida anterior do cliente. O total fica na ficha e em Contas a Pagar / a Receber, e a ficha imprime e manda por WhatsApp o extrato com tudo.

Testes: `test/purchase-subcent-totals.test.js` e `test/sale-purchase-barter.test.js`.

## Almoxarifado: saída perdida quando dois lançamentos se cruzam (02/12/2026, v302)

**O que acontecia (produção, SPRAY PRETO, 23/11):** às 10:52 foi lançada uma saída de 4 (49 → 45). Às 10:57 a saída seguinte partiu de 49 de novo. O movimento de 4 ficou registrado, mas o estoque não baixou: o sistema mostra 39, e pelas saídas deveria ter 35. A tela lia a quantidade da memória, subtraía e gravava o item inteiro. Quem estava com o cursor num campo (o formulário de saída fica dentro da própria aba) ou com uma janela aberta não recebia a atualização, porque a sincronização espera a pessoa terminar de digitar. Ao salvar, a quantidade velha sobrescrevia a nova. No simulador, com dois computadores, a saída de 4 sumia do mesmo jeito.

**Agora:**
- saída, entrada, entrega de EPI, edição de retirada, edição de entrega de EPI e exclusão de movimento mudam a quantidade por transação em `erp/almoxa/<id>/qtd` (`_alxQtdNaNuvem`). O Firebase soma em cima do valor atual da nuvem, e o movimento grava o antes e o depois verdadeiros;
- antes, a tela envia o que estiver pendente (`__erpSalvarAgora`). Depois, marca o item como já enviado (`__erpConfirmarNaNuvem`), para a sincronização não regravar a quantidade velha;
- se outra pessoa já tirou o estoque, a saída é recusada com "Estoque insuficiente. Disponível agora: X". Excluir uma entrada pode zerar o estoque, como antes;
- editar um item sem mexer no campo de estoque mantém a quantidade da nuvem. Uma contagem digitada continua valendo;
- o movimento passa a guardar o código do item (`itemId`). Excluir ou editar um movimento achava o item pelo nome, e o SAPATAO tem 7 itens com o mesmo nome (um por tamanho): o estoque devolvido ia para o primeiro tamanho da lista. Agora o item é achado pelo código. Movimento antigo sem código, de item com vários tamanhos, é excluído com um aviso para ajustar o tamanho certo à mão;
- sem conexão com a nuvem, ou com item ainda não enviado, continua o cálculo antigo.

Simulador com dois computadores: saídas com 5 s de intervalo e quase juntas, telas acompanhando, exclusão no tamanho certo, entrega de EPI e edição do item com a quantidade mudando no meio. Teste: `test/almoxarifado-stock-atomic.test.js`.

Dados para a cliente conferir: SPRAY PRETO (sistema 39, pelas saídas 35) e duas entregas de SAPATAO 36 para o Wellington em 20/11, com 17 s de diferença (provável registro repetido).

## Relatório de cheques lançados: vencimento no lugar da data de lançamento, sem empresa (02/12/2026, v301)

Pedido da cliente: a relação de cheques que vai para o fornecedor mostrava em DATA a data de lançamento, que é sempre o dia em que ela lança. Além disso, DATA não era a mesma coisa nas duas origens: no cheque do controle de cheques era a data de lançamento (`d`), e no cheque cadastrado no fornecedor era o "bom para". A coluna EMPRESA não interessa ao fornecedor. Agora, na tela, no CSV e na impressão:
- colunas CHEQUE, CLIENTE, NÚMERO, **VENCIMENTO** e VALOR;
- o vencimento é o "bom para" do cheque (`dueDate`). Se o cheque não tiver vencimento, aparece a data que ele tiver;
- a lista vai do vencimento mais próximo ao mais distante;
- os filtros de período continuam pela data de lançamento ("Ano do lançamento", "Lançados de/até"), para separar os cheques lançados no dia. O filtro "Empresa / emitente" continua na tela.

Testes: `test/cheques-print-and-hr-pagination.test.js` e `test/advance-cheque-report-rhid-october.test.js`.

## Cheque de recebimento usado de novo em venda; nome do cliente em Contas a Receber; parcela em permuta (02/12/2026, v300)

**Cheque usado duas vezes.** Ao dar baixa numa conta a receber com cheque, o cheque entra na lista do cliente com `tipo: 'Recebimento'`, `contaReceberId` e situação "Pendente", porque ainda vai compensar. A venda oferecia como abatimento todo cheque "Pendente" do cliente, sem olhar o tipo. Assim, o mesmo cheque que já quitou a conta podia abater uma venda nova, e o cliente ganhava o valor duas vezes. No simulador, um cheque de R$ 500 quitou a conta e ainda abateu R$ 500 de uma venda. Agora `openClientCheque` deixa de fora os cheques de recebimento (`receiptCheque`): eles não aparecem na venda, e o servidor recusa se vierem no pedido. Cheques lançados como adiantamento continuam valendo como abatimento.

**Nome do cliente em Contas a Receber.** A conta avulsa gravava o nome como foi digitado, e a baixa em cheque guardava os cheques em `erp/chequesCli/<nome da conta>`. Uma conta "evandro" mandava os cheques para uma lista que a venda de "EVANDRO" não lê. Agora:
- criar e editar conta usa o nome do cadastro (`canonicalCustomerName`, a mesma regra da venda);
- a baixa em cheque grava na lista do nome do cadastro;
- o estorno procura os cheques primeiro no nome do cadastro e depois no nome escrito na conta, para achar baixas antigas;
- conta recebida em cheque não troca de cliente sem estornar antes. Antes, os cheques ficavam presos no cliente antigo;
- conta de venda aceita o mesmo cliente escrito de outro jeito sem trocar o nome gravado, para continuar igual ao da venda. Outro cliente continua recusado ("muda pela venda").

**Parcela "Permuta" da venda ficando "não recebida" (V0024, BERTA).** Escolher "Permuta" na parcela marca "Recebido" e trava a caixinha. Mas três caminhos criavam a parcela sem marcar: gerar parcelas pela condição (copia a forma da 1ª parcela e grava todas como não recebidas), o "+ parcela" (copia a forma da última) e abrir de novo uma venda gravada (as parcelas pendentes vinham desmarcadas). Como a caixinha fica travada para Permuta, não dava para corrigir. A V0024 foi gravada com a permuta de R$ 18.655,00 pendente, e a BERTA aparecia devendo R$ 99.852,00. Agora:
- gerar, "+ parcela" e abrir a venda marcam a parcela Permuta como recebida;
- o servidor grava toda parcela Permuta como recebida, sem banco (`orderInput`). Para a V0024, basta abrir a venda e salvar.

**Baixa em Contas a Receber de parcela em permuta.** O diálogo de baixa não tinha "Permuta" e começava em PIX. Dar baixa ali trocava a forma para PIX "em caixa". Agora há "Permuta": o banco fica travado em "não passa pelo banco", sem cheques, e o servidor grava forma Permuta, sem banco e sem extrato.

Testes: `test/customer-name-variants.test.js` e `test/sale-barter-installments.test.js`.

## Cliente escrito de dois jeitos; adiantamento usado em parte; crédito em permuta (01/12/2026, v299)

**Ficha da tela Clientes sem os adiantamentos (EVANDRO).** A venda V0015 foi gravada como "evandro" e os adiantamentos, pelo cadastro, como "EVANDRO". A ficha da tela Clientes achava as vendas sem diferenciar maiúscula e minúscula, mas buscava adiantamentos, cheques, lançamentos manuais e saldo anterior pelo nome exato. Ao abrir, ela escolhia "evandro" (vem antes na ordem alfabética), então mostrava a venda e "Total recebido R$ 0,00". A ficha de Vendas mostrava os dois adiantamentos e crédito de R$ 5.945,00. Agora:
- `fcBuscaChange` abre pelo nome do cadastro, e a lista de nomes não repete o mesmo cliente escrito de outro jeito;
- `fcRenderFicha` junta adiantamentos, cheques, lançamentos e saldo anterior de todas as grafias;
- excluir e editar mandam o nome em que o dado está gravado (`data-cli`) e, no cheque, também o banco e a posição. Antes, excluir pela ficha um cheque com banco preenchido não achava o cheque.

**Ficha de Vendas.** O mesmo cliente aparecia duas vezes ("EVANDRO" e "⚠️ Histórico: evandro"). No "Histórico / Resumo", os dois somavam as mesmas vendas e créditos, e o total geral saía em dobro. Agora cada cliente aparece uma vez.

**Venda gravava o nome digitado.** O servidor guardava o cliente da venda do jeito que foi digitado e procurava os créditos em `erp/adtCli/<nome exato>`. Uma venda digitada como "evandro" não achava os adiantamentos de "EVANDRO" e recusava o abatimento. Agora `saveSale` troca o nome pelo do cadastro (`registeredCustomerName`) quando a diferença é só de maiúsculas, acentos ou espaços. Cliente sem cadastro continua com o nome digitado.

**Adiantamento usado em parte.** Quando a venda usa só parte de um adiantamento de cliente, o servidor guarda o que sobrou em `valor` e o total em `valorOriginal`. As duas fichas somavam `valor`, e o cliente aparecia devendo a parte usada. Exemplo: crédito de R$ 18.655,00 e venda de R$ 11.385,00 mostravam o cliente devendo R$ 4.115,00, quando ele tem R$ 7.270,00 de crédito. Agora as fichas somam `valorOriginal` (`_fcAdtValor`).

**Adiantamento de Cliente com "Forma de Recebimento" vazia.** `cleanOperationalClients` (`phase1-commercial.js`) tira das listas de cliente os nomes inativos, mas o seletor `select[id*="cli"]` também pegava `adtcli-forma`, `adtcli-banco` e `cheqcli-tipo`, e apagava as formas, os bancos e o tipo do cheque. Por isso todo adiantamento de cliente era gravado como PIX (o padrão quando a forma vem vazia) e sem banco. Agora a limpeza só mexe em `select[id$="-cli"]`, `select[id$="-cli-sel"]` e nas listas com "cliente" no nome.

**Crédito em permuta para o cliente.** Pedido da cliente: material comprado de quem também é cliente (BERTA, compra T1570), para abater numa venda futura. No **Adiantamento de Cliente**, a forma **"Permuta (material que o cliente entregou)"** esconde o banco, e o campo de vínculo vira "Compra do material (notinha)". O servidor grava a forma "Permuta" sem banco, mesmo que a tela mande um. Na venda, o crédito aparece entre os abatimentos como os outros adiantamentos, agora com o vínculo no texto ("26/11/2026 · Permuta · Compra T1570"). Usar o crédito não cria entrada no banco. As fichas mostram "Permuta" e a compra.

Continua para combinar com a cliente: o recebimento por abatimento entra em "Vendas de Metais" no fluxo de caixa. Isso vale para qualquer adiantamento usado, e também para a permuta (veja "Pontos para combinar com a cliente", item 2).

Teste: `test/customer-name-variants.test.js`.

## Agenda não sobe sozinha; varredura de telas sem permissão (01/12/2026, v298)

**Agenda "subindo sozinha".** `agdTimelineRender` terminava sempre com `el.scrollTop=primeiro*26-40`, ou seja, rolava a linha do tempo até o primeiro agendamento do dia. A agenda se redesenha a cada gravação de qualquer computador e, desde a v296, também depois do próprio salvamento. Quem estava olhando a tarde era jogado de volta para a manhã. Agora a linha do tempo guarda o dia desenhado (`dataset.dia`): no mesmo dia, mantém a rolagem; ao trocar de dia, vai para o primeiro agendamento, como antes. A rolagem da página não era afetada. No simulador: rolado até 402, outro computador salva, continua em 402.

**Varredura de permissões.** Montei no simulador o perfil real de cada usuário (abas e permissões da produção) com um banco que aplica `database.rules.json` (`.read` e `.write`) e as rotas reais do servidor. A varredura passou por thais, carlos, marlene, rafael, usuariodeadiantamento e Elaine, clicando em todas as abas de cada um, e registrou leituras e gravações negadas, rotas recusadas e avisos de erro. Também cruzei o código: o que cada aba libera (`access-claims.ts`), o que cada rota confere e o que cada tela chama. Achados:

| Tela | Quem | Problema | Correção |
|---|---|---|---|
| Ficha do fornecedor | rafael (Fornecedores sem Compras) | Não lê `erp/tickets`: saldo errado, por exemplo CICLO "deve R$ 410.207,70" em vez de R$ 105.890,59 e KUKA "deve R$ 1,4 milhão" em vez de "R$ 336.962,98 a pagar" | `GET /api/finance/supplier-ledger?cod=` (`readSupplierLedger`) entrega as compras do fornecedor só com os campos da ficha, para quem tem Fornecedores, Compras, Financeiro ou Adiantamentos. A ficha usa essa leitura quando o usuário não tem Compras e mostra "Carregando…" até chegar. Agora o rafael vê os mesmos saldos da Elaine |
| Ficha do fornecedor | quem não tem Compras ou Contas a Pagar | Botões que falhariam: editar/excluir compra, excluir pagamento, "Compensar adiantamentos" | escondidos para quem não pode usar |
| Fornecedores e Clientes, botão de troca | thais, carlos | "Você não tem acesso a este cadastro" | o botão some (`master-data-forms.js`) |
| Funcionários, "🏢 Empresas" | carlos | "Apenas administradores podem gerenciar empresas" | o botão some para quem não é administradora |
| Agenda, cadastro rápido | thais, carlos, marlene | lista vazia e cadastro recusado | corrigido na v297 |
| Ao entrar | vários | leituras negadas sem efeito na tela (`calendarEvents`, `ownerBills`, `chequesControle`, `listaCompras`) | conferem a permissão antes de ler |

Possíveis para perfis que hoje ninguém tem, sem correção: Contas a Receber sem Clientes (lista de clientes vazia e "Cadastrar" recusado), Compra de sucata sem Contas a Pagar ("Desfazer pagamento" e "Usar adiantamento" dentro da compra) e Funcionários sem Contas a Pagar (vale-transporte gera contas a pagar).

Testes: `test/agenda-timeline-scroll.test.js`, `test/supplier-ledger-permissions.test.js` e a rota nova no contrato. Simulador: `browser/fake-rtdb-rules.mjs` (banco com regras por usuário), `erp-harness-perm.mjs` e `perm-sweep.mjs` no scratchpad.

## Notinha mostra a permuta; cadastro rápido de cliente na agenda (01/12/2026, v297)

**Notinha com permuta.** A cliente usou o desconto porque o fornecedor precisa ver na notinha que o valor foi abatido. Com a permuta na parcela, a notinha já mostrava o abatimento, mas com rótulos genéricos ("Pagamentos e abatimentos posteriores", "Pagamento · Permuta"). Agora `printPaymentSnapshot` separa a permuta (`barter`):
- "Situação financeira do pedido" ganha a linha **"Abatido em permuta (troca por mercadoria)"**, e "Pagamentos e abatimentos posteriores" fica só com o resto;
- a lista passa a se chamar "Pagamentos e permutas registrados", com a operação "Permuta: abatido com mercadoria";
- nas parcelas, a linha da permuta sai como "Permuta · Paga".

Na T1735 corrigida: R$ 22.398,95 de total, R$ 13.612,50 abatidos em permuta e R$ 8.786,45 de saldo a pagar.

**Cadastro rápido de cliente na Agenda de entregas.** Para thais, carlos e marlene (agenda sim, permissão "Clientes" não), o cadastro rápido sempre dava "Cliente não cadastrado: Seu perfil não pode alterar o cadastro de clientes", às vezes duas vezes. E pior: a regra de `erp/clientes` exige `canCustomers`, então a lista de clientes da agenda vinha vazia para eles ("Falha ao atualizar do Firebase"). Decisão do usuário: liberar só o cadastro rápido.
- `GET /api/master-data/customers` (`listAgendaCustomers`) entrega código, nome, telefone, WhatsApp e situação dos clientes não apagados, para quem tem "Clientes" ou usa a agenda (`canDeliveryAgenda`/`canCoordination`). Não entrega CPF/CNPJ, limite nem outros dados.
- `changeCustomer` aceita `action:'create', source:'agenda'` de quem usa a agenda sem "Clientes", só com nome, telefone, WhatsApp, CPF, CNPJ, e-mail e cidade. Editar, excluir, juntar e criar fora da agenda continuam exigindo "Clientes". Nome repetido continua recusado.
- A agenda usa essa lista quando o usuário não tem "Clientes". O botão "Salvar e selecionar" não envia duas vezes e confere também a lista do servidor antes de criar.

Testes: `test/agenda-quick-customer.test.js`, a rota no contrato de `test/api-endpoints-contract.test.js` (junto com `inventory/movements`, que faltava) e teste de tela como a thais: lista com 23 clientes, cliente criado uma vez com dois cliques e já selecionado, sem aviso de erro.

## Permuta na parcela da compra, igual à venda (01/12/2026, v297)

Na v295 a permuta da compra ficou só na baixa de Contas a Pagar. O uso real mostrou que isso confundia: na venda, a permuta é escolhida na forma da parcela; na compra, a cliente não achou a opção e lançou a permuta como **desconto**. A T1735 do LUCAS PEREIRA ficou com R$ 22.398,95 de produtos, R$ 13.612,50 de desconto e total de R$ 8.786,45. O valor a pagar estava certo, mas a compra ficava registrada menor do que foi, e a notinha mostrava um desconto que não existiu.

Agora a compra funciona como a venda:
- "Permuta" entrou nas formas da parcela da tela de compra (`INSTALLMENT_FORMS`) e do servidor (`PAYMENT_FORMS` em `installments.ts`).
- O resumo das parcelas avisa: "R$ X em permuta: já ficam quitados ao salvar, sem banco".
- **Ao salvar** (`createPurchaseOrder`), cada conta de parcela em permuta já nasce paga. `settleBarterPayable` grava o pagamento `{valor, banco:'Permuta', forma:'Permuta', permuta:true}` com a data da parcela, sem extrato. O saldo da compra desconta a permuta, e a situação fica "Pago" ou "Parcial".
- **Na edição** (`editPurchaseOrder`), a parcela em permuta que for recriada ou ajustada sem pagamento também é quitada. Parcela já paga continua exigindo estorno antes de mudar.
- Desfazer a permuta (Excluir no histórico de pagamentos) deixa a parcela em aberto, com a forma prevista "Permuta". A baixa em permuta em Contas a Pagar (v295) continua existindo para compras já salvas.

Exemplo do Lucas, do jeito certo: compra de R$ 22.398,95, sem desconto, com a parcela 1 de R$ 13.612,50 em Permuta (já paga) e a parcela 2 de R$ 8.786,45 em PIX (a pagar).

Defeito achado ao simular a correção da T1735 com os dados reais. Às 10h04 a Elaine excluiu o pagamento pelo banco da T1735; a conta voltou a "Pendente", mas ficou com o banco do pagamento anotado (`bancoCod` BC-003, itau manuela). A regra `untouchedPayable` (`purchase-edit.ts`) tratava `bancoCod` como sinal de pagamento, e a edição recusava mudar as parcelas com "Já existe parcela paga desta compra". `bancoCod` saiu da regra. Pagamentos, valor pago, compensação, data de pagamento e lançamento no extrato continuam sendo conferidos. Com isso, a T1735 aceita a correção sem mexer no dado: total de R$ 22.398,95, parcela 1 em permuta paga, parcela 2 em PIX aberta, situação "Parcial" (simulado com a cópia da produção).

Testes: `test/purchase-barter-installment.test.js` (fechamento parcial e total, edição, desfazer, pagamento do resto pelo banco, tela) e teste de tela salvando a compra pelo botão com o servidor real (conta e compra ficam "Pago", sem extrato).

## Varredura geral do Firebase e da sincronização; gravações simultâneas (01/12/2026, v296)

Produção (leitura autorizada), sem defeito:
- regras publicadas iguais a `database.rules.json`;
- nenhuma gravação recusada (`sync_rejected`) nem falha de salvamento em 7 dias;
- `_ts` parado por 60 s, ou seja, sem laço de gravação;
- compras, contas, extrato (com a permuta), adiantamentos e vendas x contas a receber batem;
- fichas de 103 fornecedores e notinhas de 172 compras fecham a conta;
- 42 abas e 351 cliques sem erro;
- `erp` com 5,4 MB. Os maiores nós são registros de operação do servidor (`financePayableOperations` 1,5 MB), que o navegador não baixa. O `historico` (cerca de 1 MB) é baixado e cresce todo dia.

Defeitos achados com dois computadores no mesmo banco simulado (cópia da produção):

1. **Gravação simultânea deixava um computador desatualizado.** Quando A e B salvam ao mesmo tempo (as duas gravações em trânsito juntas), a última a chegar sobrescreve `erp/_ts`. O computador que gravou por último nunca recebe o `_ts` do outro, então não recarrega: a tela fica com o dado antigo até a próxima gravação de alguém. Se ele editar o mesmo registro nesse meio-tempo, apaga a edição do outro. O SDK já tinha o dado novo; só a tela não era avisada. Reproduzido duas vezes (relógio do B 7 ms à frente).
   - Correção: depois de cada salvamento confirmado sem mudança nova pendente, `_fbVerificarDepoisDeSalvar` agenda a mesma sincronização adiada que já existia (`_fbAgendarSyncCompletoDeferido`). Ela espera janela fechada e ninguém digitando, e relê a cópia local.
   - Conferido: com intervalo de 0, 300 e 1.500 ms, os dois computadores ficam iguais. Não há gravação nos 30 s seguintes. Com a janela aberta no A, nada recarrega no meio, e o A atualiza 2 s depois de fechar.
2. **Primeiro salvamento da sessão regravava listas inteiras.** `_fbRegistrarBaseConfirmada` só guardava a base "já está na nuvem" registro a registro, em nós que são objetos. Listas (`metais` e as listas de excluídos) e valores simples (`viagemLimite`) iam inteiros no primeiro salvamento de cada computador. Se outro computador cadastrasse um material nesse instante, a lista regravada o tirava de `erp/metais`. Ele voltava sozinho pelo registro em `erp/estoque`, mas ficava fora da lista no banco até a próxima gravação. Agora listas e valores simples também entram na base e só são enviados quando mudam.

Testes: `test/sync-concurrent-saves.test.js`, e testes de tela com dois navegadores (`browser/two-pcs.mjs`, `metais-race.mjs` e `modal-defer.mjs` no scratchpad).

## Permuta na baixa de Contas a Pagar (01/12/2026, v295)

Pedido da cliente: pagar a compra T1990 (533 kg, R$ 18.655,00) descontando de uma carga que o fornecedor levou. A venda já tinha "Permuta" como forma da parcela, mas a compra não. Antes não havia jeito certo de registrar isso: a baixa em Contas a Pagar e o adiantamento exigem banco e criam saída no extrato, e um desconto do valor todo zeraria a compra nos relatórios.

Como ficou (decisão: na baixa de Contas a Pagar, e não na parcela da compra):
- Na janela "Baixar pagamento", o campo **Como foi pago** tem "Pelo banco (sai do extrato)" e "Permuta (troca por mercadoria, não sai dinheiro)". Com permuta, o campo de banco some e aparece "Quitado em permuta nesta operação: R$ X. Nada sai do banco.". Se a forma prevista da conta for permuta, a janela já abre com permuta.
- Vale para qualquer conta, inclusive compra já salva. Aceita valor parcial (o resto paga pelo banco) e pode ser combinada com abatimento de adiantamento.
- **Servidor (`payPayable`):** `method: 'permuta'` grava o pagamento como `{valor, banco:'Permuta', forma:'Permuta', permuta:true}`, sem `movBancoId` e sem lançamento em `lancBanco`. Recusa permuta com banco, permuta sem valor e forma desconhecida. As duas conferências "toda baixa em dinheiro tem saída no extrato" (na baixa e no "Verificar situação") pulam a permuta.
- **Desfazer:** "Excluir" no 🕒 Histórico de pagamentos funciona como antes, e o aviso diz que o banco não é mexido. O mesmo vale para "Desfazer" na edição da compra e para a exclusão da compra.
- **Ficha do fornecedor:** a linha aparece como "Pagamento em permuta – Ticket T…" e conta como pago.
- **Fluxo de caixa:** não conta permuta como dinheiro saído em "Saldo Compra Sucata". Na venda, a permuta continua entrando em "Vendas de Metais" (ver a nota sobre o fluxo, mais abaixo neste arquivo); essa assimetria fica para decidir com a cliente.
- **Notinha impressa:** o pagamento aparece em "Pagamentos registrados após o pedido" com a forma "Permuta".

Testes: `test/payable-barter-payment.test.js` (servidor, tela de baixa, fluxo e textos) e teste de tela com o servidor real no banco simulado (T1990 paga em permuta, extrato vazio, ficha quitada).

## Aviso "Falha ao confirmar dados no Firebase" preso ao abrir o sistema (01/12/2026, v295)

No print da cliente (tela de compra, 01/12) aparecia, no canto, "Falha ao confirmar dados no Firebase (Alterações locais ainda não confirmadas na nuvem.). As alterações ainda estão pendentes…".

Causa: o navegador guarda a marca `mm_fb_pendente` quando uma gravação não termina. Ao abrir o sistema com essa marca, o aviso vermelho já aparece (`_fbSaveReceipt.error`). Se, nessa hora, o navegador não tem dados locais para enviar, `_fbCarregarComProtecoes` zerava a marca, mas não tirava o aviso. Ele ficava na tela até alguém salvar alguma coisa. No simulador, ficou 45 s, com a marca já em "0".

Correção: `_fbDescartarPendenteAnterior` zera a marca e, se o aviso ainda é o da sessão anterior e nada foi pedido nesta sessão, publica `{pending:false,error:null}`. Uma falha de gravação desta sessão continua aparecendo normalmente.

Testes: `test/stale-pending-banner.test.js`, e teste de tela abrindo o sistema com a marca: o aviso não aparece e a marca vai para "0".

## Vales: marcar quais recibos imprimir em lote (01/12/2026, v294)

Pedido da cliente: imprimir em lote só alguns vales. Exemplo: o Reinaldo tem várias parcelas, e nem todas são impressas no mês.

- A tabela de Vales ganhou uma primeira coluna com uma caixa de marcar em cada vale. A caixa do cabeçalho marca ou desmarca todos os vales do filtro (mês, ano ou dia e situação), inclusive os das outras páginas. A linha marcada fica destacada.
- Com algum vale marcado, o botão vira "Imprimir N marcados" e imprime só os marcados que estão no filtro, dois por folha A4, ordenados por funcionário. Aparece também "Desmarcar todos".
- Sem nenhum marcado, o botão continua "Imprimir recibos em lote" e imprime todos do filtro, como antes.
- Se os marcados ficaram fora do filtro (por exemplo, marcou em novembro e filtrou outubro), o sistema avisa em vez de imprimir o mês inteiro.
- A seleção fica só na tela aberta e não é gravada.

Código: `_VALES_SELECIONADOS`, `valeAlternarSelecao`, `valeMarcarTodos`, `valeLimparSelecao` e `_valeAtualizarSelecaoUI` em `app-core.js`. `valeGerarTodosRecibosMes` usa os marcados.

Testes: `test/vales-print-selection.test.js`, e teste de tela com a cópia dos dados (25 linhas na página, 2 marcados imprimem 2 recibos, "marcar todos" pega os 27 do filtro).

## Estoque igual para todos os usuários; venda de 20/11 contada duas vezes (30/11/2026, v293)

A cliente estranhou: o Estoque mostrava 23.188,3 kg de COBRE MEL, e a venda de 19.600 kg lançada pela Elaine dizia "disponível 10.678,82 kg".

Causa no código: a tela de Estoque soma as compras (`erp/tickets`), as vendas (`erp/vendas`) e as entregas do fechamento de cliente (`erp/fcLanc`) que estão no navegador. Cada uma dessas leituras tem a sua permissão (`canPurchasing`, `canSales`, `canFinance`). Com a permissão de Estoque, mas sem uma delas, a tela calculava sem aquela parte:

| Usuário | Falta | O que via |
|---|---|---|
| thais, carlos | Vendas | estoque sem descontar as vendas (COBRE MEL 23.188,3 em vez de 10.678,8) |
| rafael | Compras | tudo negativo (COBRE MEL −30.770,7) |

O "Quanto tem no pátio agora?" do Editar usava a mesma conta, então um ajuste feito numa dessas telas gravava a saída manual errada para os outros.

Correção:
- **Servidor:** `GET /api/inventory/movements` (`server/modules/inventory`), só com a permissão de Estoque. Devolve material, `matBase`, `ident` e peso das compras (sem venda e sem pesagem já juntada em notinha, como `_ticketsNoEstoque`), das vendas e das entregas. Não devolve cliente, fornecedor nem preço.
- **Tela:** `_estoqueMovimentos` usa os dados do navegador para o que o usuário pode ler e os do servidor para o resto. Com todas as permissões, nada muda e o servidor não é chamado. `_estoqueTotaisPorChave`, `getEntradasMaterial` e `getSaidasMaterial` passam por ela. Os dados do servidor são pedidos de novo quando o `erp/_ts` muda.
- Enquanto os dados não chegam, o Estoque mostra "Carregando as compras e vendas para calcular o estoque…" em vez de números errados. "Editar" e "Excluir" esperam, e a venda mostra o estoque como desconhecido. Se o servidor falha, aparece a mensagem com "Tentar de novo". Resposta sem as três listas conta como falha.

Dado na produção: entre 23/11 (08h) e 24/11 (08h), alguém zerou COBRE MEL, COBRE MEL MOÍDO, COBRE MISTO, COBRE MISTO MOÍDO e LATINHA por uma tela sem vendas. As saídas manuais ficaram iguais a tudo o que tinha entrado até ali (MOÍDO 3.363,2 = 3.363,2; MISTO MOÍDO 106,4 = 106,4; LATINHA 38.173,7 = 38.173,7). As vendas V0017 (MAVERICK: 12.509,5 kg de COBRE MEL e 3.354,5 kg de MOÍDO) e V0016 (TRANSFORMA: 28.460 kg de LATINHA), de 20/11, já tinham saído do pátio, mas foram lançadas às 16h35 de 23/11. Quem vê vendas as descontava de novo. A LATINHA foi renomeada para LATINHA PRENSADA PALETIZADA em 24/11 e levou a saída manual junto. Correção com autorização, aplicada depois da publicação da v293: saídas manuais do COBRE MEL 18.261,2 → 5.751,7; do MOÍDO 3.363,2 → 8,7; da LATINHA PRENSADA PALETIZADA 38.173,7 → 9.713,7. Todos passam a ver 23.188,3, 3.547,0 e 37.580,1 kg.

Testes: `test/inventory-stock-movements.test.js`, mais os ajustes em `matriz-estoque-aniversarios-regression.test.js` e `regressions-v30.test.js`. Teste de tela com a cópia da produção para os três perfis (todas as permissões, sem Vendas, sem Compras).

## Ficha do fornecedor e Fluxo de caixa contam o adiantamento usado no fechamento (26/11/2026, v292)

Varredura depois da v291 (leitura da produção autorizada). Compras, contas, adiantamentos, extrato e notinhas impressas das 135 compras batem. A conferência da ficha de cada fornecedor achou 3 fichas com o saldo errado:

| Fornecedor | Ficha mostrava | Certo |
|---|---|---|
| CICLO | R$ 5.294,27 a pagar | CICLO deve R$ 26.745,93 (adiantamentos livres) |
| FABIO DARCI BERTUZZI (KUKA) | R$ 421.784,18 a pagar | R$ 406.311,18 a pagar |
| ISMAEL GILBERTO ULLER | R$ 12.687,23 a pagar | R$ 14.690,14 a pagar (T1511) |

Causa: quando o fechamento da compra usa só parte de um adiantamento, o servidor (`create-purchase-order.ts`) baixa o `valor` do adiantamento e guarda o uso no recibo da compra (`reciboFinanceiro.adiantamentos`). Ele não cria um registro de "parte", como a compensação feita depois do fechamento cria (`origem: 'compensacao_cp'`). Quando o fechamento termina um adiantamento que já tinha parte usada, o `valor` volta a ser o valor original. A ficha (`ffRenderFicha`) e o Fluxo de caixa somavam o `valor` de cada registro, então:
- **CICLO:** os R$ 32.040,20 do adiantamento de R$ 90.000 usados no fechamento da T1421 não apareciam;
- **KUKA:** faltavam os R$ 15.473,00 usados no fechamento da T1117;
- **ISMAEL:** os R$ 2.002,91 já compensados na T701 contavam duas vezes.

Correção, só na tela (os dados estão certos e não mudam):
- `_ffClosingAdvanceUses` lê os usos no fechamento dos recibos das compras, e `_ffAdvanceClosingSplit` divide o adiantamento em partes, uso no fechamento e o que sobra, somando o valor original;
- **ficha:** cada uso no fechamento vira uma linha "Parte do adiantamento … usada no Ticket T…" com "Usada no fechamento da compra em …", sem Editar nem Excluir (o uso se desfaz editando a compra). Quando o fechamento terminou o adiantamento, o último pedaço fica na própria linha do adiantamento, como antes. O "Total pago" usa o valor de cada linha;
- **Fluxo de caixa:** "Adiantamentos Forn." de novembro passou de R$ 6.600.412,17 para R$ 6.645.922,46, que é a soma dos adiantamentos pagos no mês.

Adiantamento sem uso no fechamento, ou com dado que não fecha com o valor original, continua como antes.

Fora do código, no cadastro de fornecedores: 3 códigos são de duas pessoas diferentes, de cadastros de agosto e setembro: F001 (NARDO e MAICON DIAS), F006 (ADRIANA DA SILVA e JAIR ESTACIO) e F279 (CLEITON FERRARI e MARCIO SANTANA). As telas mostram só um por código, então MAICON DIAS, JAIR ESTACIO e MARCIO SANTANA não aparecem. Salvar a edição do visível grava os mesmos dados no escondido. Nenhum dos três escondidos tem compra ou adiantamento.

Corrigido na produção em 27/11/2026, com autorização e backup: MAICON DIAS ficou F692, JAIR ESTACIO F693 e MARCIO SANTANA F694. Mudou só o `cod` desses 3 cadastros, com uma linha "Código corrigido" no Histórico para cada um. Os outros códigos repetidos são a mesma pessoa cadastrada duas vezes (NARDO, SILVIO ELIAS JUNIOR, FERNANDO JUNG, GILBERTO/GIBA DUTRA, LUIZ GONZAGA, ALEXANDRE) e ficaram como estão.

Testes: `test/supplier-ledger-closing-advances.test.js` e um caso novo em `test/cash-flow.test.js`.

## Volta a ordem antiga dos adiantamentos: primeiro a sobra (saldo devedor) (26/11/2026, v291)

Depois da v289, a cliente explicou que o certo é continuar descontando primeiro do saldo devedor do fornecedor (a sobra das compras anteriores), como era antes. Ela não estava entendendo o que acontecia. Por isso a ordem "adiantamentos desta carga primeiro" da v289 saiu toda:
- `advancesThisLoadFirst`, `loadFirstAdvances` e `purchaseAdvanceOrder` (purchase-order.js);
- o terceiro parâmetro de `erpPayablesCompensateAdvance` (web/erp/payables.tsx);
- `advanceOrder` em `payPayable`/`applyAdvances` (payables.ts);
- a ordenação de `pendentesAdt` por `_approved` (app-core.js).

Voltou a regra de antes:
- **no fechamento,** os marcados são usados na ordem da lista do fornecedor (a ordem de cadastro, com a sobra antes dos adiantamentos novos);
- **depois do fechamento,** o servidor usa primeiro o adiantamento reservado à compra e depois os outros, do mais antigo para o mais novo.

Ficou da v289 a parte que ajudou a cliente a entender: cada adiantamento marcado no fechamento mostra "Usa o valor todo.", "Usa R$ X e sobram R$ Y." ou "Não entra: o pedido já fica pago com os de cima.". O aviso de baixo agora diz só "Os marcados são usados de cima para baixo, até pagar o pedido.".

Notas dos dois exemplos:
- **T1421 (R$ 32.040,20):** "Usa R$ 32.040,20 e sobram R$ 14.090,78." na sobra, e "Não entra" nos PIX de 25/11.
- **T863 (v288):** a edição continua mostrando cada adiantamento usado na compensação.

Testes: `test/purchase-order-advance-notes-and-materials.test.js`, que substitui `purchase-advance-load-first.test.js`, e teste de tela do fechamento e do "Usar adiantamento nesta compra".

## Varredura depois da v289; material excluído volta ao cadastro quando a compra o usa (26/11/2026, v290)

Verificações sem defeito:
- **Simulador:**
  - 44 abas e 316 cliques sem erro;
  - dois computadores no mesmo banco: o que um lança aparece no outro com o "Pedido lançado" no Histórico; a exclusão feita no outro devolve o adiantamento;
  - nenhuma gravação repetida com a tela parada, antes ou depois de cada ação.
- **Produção (leitura autorizada):**
  - nenhum erro de gravação registrado pelas telas em 48 h e `_ts` parado em 20 s;
  - as 122 compras do servidor batem com as contas a pagar. A T1431 só tem `CP-AJUSTE-T1431-…`, criada por "Tirar desta compra", e não `CPPO_`;
  - adiantamentos: valores, compensado e usos (recibos + `adtUsos`) fecham;
  - extrato: as 246 saídas têm origem, e todo adiantamento e pagamento em dinheiro tem sua saída;
  - vendas x contas a receber batem. A V0016 está "Pendente" porque vence no dia da venda (regra de `sale-order.ts`);
  - nenhuma pesagem presa a compra excluída.
- **Estoque negativo de RODA (−3.604,5 kg) e CHUMBO (−961,9 kg):** é dado, não defeito. As vendas de 19/11 (5.820 kg e 1.035 kg) passam das compras lançadas, e o estoque inicial desses materiais está zerado.

Defeito: a CHAPA DURA foi excluída do cadastro em 23/11 como "material sem movimento". Em 25/11, a edição da T781 passou a usar 223,5 kg dela. A tela nova de compra não cadastrava o material usado: só o fechamento antigo cadastrava as variantes, e a edição pelo servidor não cadastrava nada. O material continuou marcado como excluído, e a tela de Estoque escondia os 223,5 kg. A recuperação automática pula de propósito material excluído (regra da v30: compra antiga não ressuscita material excluído).

Correção:
- **Código:** `registerPurchaseMaterials` (purchase-order.js), chamado em `finishPurchaseSave` e `afterConfirmedPurchaseEdit`, passa cada material da compra confirmada por `_garantirMetalCadastrado`, que tira a marca de excluído e devolve o material ao cadastro. Isso só vale quando o material não está no cadastro ou está marcado como excluído; nome antigo de material renomeado continua no nome novo. Usar o material numa compra nova conta como reativação, como já era no fluxo antigo.
- **Produção:** feito backup em `scratchpad/prod/backup-chapa-dura.json`. Depois:
  - `CHAPA DURA` saiu de `erp/estoqueDeleted` (transação);
  - voltou a `erp/metais` e ganhou `erp/estoque/CHAPA DURA`;
  - entrou uma linha no Histórico ("Estoque", "Restaurado") e o `_ts` foi atualizado.

  A tela de Estoque mostra 223,5 kg. As outras quatro marcas com movimento (LATINHA SOLTA BATIDA, CROMO MAG, RODA DE CAMINHAO, MEDALHA) são nomes antigos de materiais renomeados e contam no nome novo.

Testes: `test/purchase-advance-load-first.test.js` e teste de tela (compra editada com material excluído: marca sai da nuvem, material volta ao cadastro e aparece no Estoque).

## Adiantamentos desta carga antes da sobra antiga; fechamento mostra quanto entra de cada um (26/11/2026, v289)

Queixa da cliente (CICLO, F619): na primeira notinha (T1379, R$ 62.280,20) os adiantamentos apareciam separados. Depois de tirar um material, a tabela virou só "Saldo devedor anterior". Ela excluiu e lançou de novo (T1421, R$ 32.040,20), marcou os adiantamentos e a tabela continuou só com o acumulado.

Leitura da produção (autorizada):
- **T1379, 11:28:** lançada sem adiantamento. Às 11:29 foram usados R$ 58.786,13: a sobra do PIX de R$ 90.000,00 de 24/11 (R$ 46.130,98, porque R$ 30.653,18 foram para a T983 e R$ 13.215,84 para o saldo inicial), mais os PIX de 25/11 de R$ 4.010,00 e R$ 8.645,15.
- **14:02 a 14:09:** a compensação foi desfeita e usada de novo três vezes, com o total já em R$ 32.040,20, até a exclusão da T1379.
- **T1421, 14:11:** marcados os adiantamentos. O servidor aplicou na ordem da lista, a sobra de 24/11 primeiro, e ela sozinha pagava tudo. Os dois PIX de 25/11 ficaram livres.
- **Saldos:** todos certos. O CICLO tem R$ 26.745,93 livres (14.090,78 + 4.010,00 + 8.645,15). Nada mudou na produção.

O "acumulado" é a regra da v263: a sobra de adiantamento já usado em outra compra aparece como "Saldo devedor anterior". O defeito era outro: no fechamento, a tela deixava marcar adiantamentos que não iam entrar, sem avisar. Além disso, ao usar de novo depois de uma edição, o sistema sempre começava pela sobra mais antiga, e os adiantamentos dados durante a carga saíam da notinha.

Mudanças:
- **Ordem "desta carga primeiro"** (`advancesThisLoadFirst` em purchase-order.js). Um adiantamento é sobra quando:
  - já foi usado em outra compra ou conta (`printAdvanceUsedElsewhere`, ou `valorCompensado` maior que o usado nesta compra);
  - é crédito ou saldo;
  - ou tem data até o último dia em que uma notinha anterior do fornecedor usou adiantamento (`printCarriedCutoff`).

  É a mesma regra da impressão. Os outros adiantamentos são desta carga e vêm primeiro; dentro de cada grupo, vale a data mais antiga.
- **Fechamento:**
  - a lista de adiantamentos vem nessa ordem (`loadFirstAdvances` nos pontos que montam a lista e na conferência de atualização);
  - os marcados seguem para o servidor (`advanceCodes`) e para o cálculo local (`pendentesAdt` em app-core) na mesma ordem;
  - cada adiantamento marcado mostra "Usa o valor todo.", "Usa R$ X e sobram R$ Y." ou "Não entra: o pedido já fica pago com os de cima." (`showAdvanceUse`, que desconta antes o crédito antigo marcado, como o servidor);
  - com dois ou mais adiantamentos, a tela avisa que os marcados são usados de cima para baixo.
- **Depois do fechamento** ("Usar adiantamento nesta compra" e "usar de novo" depois de desfazer e salvar a edição): `purchaseAdvanceOrder` manda a ordem em `erpPayablesCompensateAdvance(id, valor, ordem)` (web/erp/payables.tsx), que envia `advanceOrder` ao servidor.
- **Servidor** (`payPayable`, `applyAdvances` em payables.ts):
  - aceita `advanceOrder`, com até 200 códigos sem repetição; formato inválido dá `INVALID_ADVANCE_ORDER`;
  - continua usando primeiro o adiantamento reservado ao próprio ticket; depois segue a ordem recebida, e o que não estiver na lista vai por data;
  - a ordem entra na assinatura da operação.

  Sem ordem (Contas a Pagar e "Usar da mais antiga para a mais nova", que reparte entre várias compras), nada muda: vale a data.

Com a regra nova, na T1421 os PIX de 25/11 entrariam inteiros, e a sobra só com R$ 19.385,05.

Testes:
- `test/purchase-advance-load-first.test.js`: caso CICLO, uso parcial só nesta compra, notas de uso e passagem da ordem;
- `test/payables-advance-reconciliation.test.js`: ordem no servidor e ordem inválida.

## Edição da compra mostra cada adiantamento da compensação (25/11/2026, v288)

Dúvida da cliente na T863 (HUMBERTO MESCH): a notinha e a Ficha do fornecedor mostravam os dois adiantamentos separados (R$ 10.723,52 de 16/11 e R$ 75.000,00 de 23/11), mas a edição da compra mostrava uma linha só, "Compensação de adiantamento R$ 85.723,52". Os valores estavam certos: os dois foram usados depois do fechamento, num clique só, e o servidor grava isso como um pagamento com `adtUsos` (código e valor de cada adiantamento).

Agora, em "Pagamentos e compensações feitos depois do fechamento", cada linha continua com o total e um só "Desfazer" (o estorno devolve todos os adiantamentos daquele pagamento), e embaixo lista os adiantamentos usados: "Adiantamento de 16/11/2026 (PIX): R$ 10.723,52". Data e forma vêm de `ADT_POR_FORN` do fornecedor; se o adiantamento não for encontrado, mostra o código. Pagamentos antigos sem `adtUsos` ficam como antes.

Testes: `test/purchase-order-history-and-cheques.test.js`; teste de tela com a T863 da cópia da produção.

## Notinha "sumida" T1247; compra lançada e excluída entram no Histórico (25/11/2026, v287)

Queixa: a notinha de ALAN CACHIMBO de R$ 61.643,20, lançada hoje, sumiu; só a T1049 aparecia. Leitura da produção (autorizada):
- `purchaseCreateOperations/erp_thais_5fd08d57…`: T1247 criada às 14:27:14 por thais (12 itens, 1.834,9 kg, sem adiantamento e sem pesagem de origem, conta `CPPO_T1247` com vencimento em 25/11/2026);
- `purchaseDeleteOperations/thais_195d5e12…`: excluída às 14:29:59 por thais, `CONFIRMED`, com a conta `CPPO_T1247`;
- nenhuma outra notinha nem conta de R$ 61.643,20 (não foi lançada de novo).

Não foi falha de gravação: a exclusão só acontece pela lixeira do Histórico de compras ou da Ficha do fornecedor, depois de clicar OK em "Excluir a compra T1247?". Nesse horário, a mesma pessoa mexia na T1049 (adiantamento às 14:28, pagamentos desfeitos às 14:31 e 14:32, edição às 14:33), e a lixeira da T1247 fica na linha logo acima.

Recuperação na produção (backup em `scratchpad/backup-t1247-antes-restaurar.json`), em uma gravação só:
- `tickets/T1247` e `contasPagar/CPPO_T1247` voltaram do registro de criação;
- `ticketsDeletedV2/T1247` e `contasPagarDeleted/CPPO_T1247` apagados;
- `_untomb/tickets/T1247` e `_untomb/contasPagar/CPPO_T1247`, para que o computador que excluiu tire a compra da lista local de excluídos;
- entrada no Histórico ("Compra Sucata", "Restaurado") e `_ts`.

O estoque é calculado pelas notinhas, então voltou junto. Conferido no simulador com a lista local de excluídos da thais: a compra aparece no filtro "cach" ao lado da T1049, inclusive depois do F5, e o navegador não tenta apagá-la de novo. Na produção, a compra continuou lá nos 4 minutos seguintes.

Defeito corrigido: o Histórico mostrava "Pedido editado", mas não o lançamento nem a exclusão de uma compra. Por isso a exclusão parecia sumiço. Agora:
- `finishPurchaseSave` (só depois da confirmação do servidor) registra "Pedido lançado", com número, fornecedor e total;
- `excluirEntradaCompra`, depois do `CONFIRMED`, registra "Compra excluída", com número, fornecedor e valor, e guarda a cópia da compra no registro do Histórico. Exclusão recusada não entra.

Testes: `test/purchase-order-delete-guard.test.js`.

## Revisão depois da v285; recarga automática respeita formulário aberto (25/11/2026, v286)

Verificações, todas sem defeito, no simulador com a cópia da produção e as permissões reais:
- **Cliques:** 446 cliques nas 44 abas como Elaine, sem nenhum erro de tela.
- **Dado do servidor alterado só na tela** (o padrão dos defeitos da v279 e da v282): depois de abrir todas as abas, notinhas, adiantamentos, contas a pagar e a receber, vendas, clientes, fornecedores, bancos e extrato ficaram iguais à nuvem, comparando registro a registro.
- **Abrir abas:** não grava nada (só a marcação de chat lido).
- **Conflito de notinha** (fonte possível do aviso "Conflito de sincronização em ticket…", mostrado como "Falha ao confirmar"): nenhuma notinha fica "pendente" sem edição. Até a v282, o arredondamento das 42 notinhas do servidor com sobra de centavos criava essas pendências falsas, e o pagamento seguinte pelo servidor gerava o conflito.
- **Primeira gravação da sessão:** manda 41 itens (2 KB), dos quais 38 iguais (apagados e agenda); da segunda em diante, só o que mudou. Ficou como está.
- **Produção:** `erpAudit` sem falha de salvamento.

Defeito corrigido: a recarga automática da v281 só esperava por `#modal-ov`, janelas `*-ov` e campo com o cursor dentro. Uma janela das telas novas (React, `aria-modal`) ou um formulário preenchido pela metade, sem o cursor no campo, eram perdidos se a versão nova chegasse depois de 1 minuto sem uso. Agora `_telaParadaParaRecarregar` também espera:
- com `[aria-modal="true"]` ou `[role="dialog"]` visível;
- enquanto houver na tela um campo em que a pessoa digitou ou escolheu algo (eventos `input` e `change` com `isTrusted`), exceto pesquisa e filtro.

Testes: `test/stock-weighing-double-count.test.js`; teste de tela (campo digitado, diálogo aberto, saída da tela: 3/3) e o da versão nova (4/4).

## Agenda grava a situação na hora; salvamento sem sessão não dá erro (25/11/2026, v285)

Leitura da produção depois da v284 (só leitura):
- nenhuma falha de salvamento em `erpAudit` desde a publicação;
- regras publicadas idênticas a `database.rules.json` (lidas por `/.settings/rules.json`);
- os backups diários de 20/11 a 25/11 e a agenda atual (55 agendamentos) nunca tiveram um "Chegou".

Criar agendamento sempre funcionou; mudar a situação nunca chegou à nuvem. Era o laço de gravações (corrigido na v282), que recarregava várias vezes por segundo, somado à recarga que copiava a nuvem por cima do clique ainda não salvo (corrigida na v283).

Mudanças:
- `agendaStatus` (CHEGOU, CANCELAR, VOLTAR) grava na hora em `erp/agendaEntregas/<id>/status` e `_upd`, com `_ts` e `_user` no mesmo `update`, sem esperar os 0,8 s do salvamento geral. Se a nuvem recusar, a tela volta à situação anterior e avisa o motivo;
- `_fbSalvarAgoraInterno` sem sessão (logout, inclusive por inatividade, ou sessão caída) não tenta gravar nem publica erro. Mantém `mm_fb_pendente` e grava depois do próximo login.

Testes:
- `test/server-owned-sync-deletions.test.js`;
- teste de tela com outro computador gravando a cada 0,3 s: 5 CHEGOU e 1 VOLTAR gravados, e o outro computador vê;
- recusa da nuvem: volta a "Agendado" e avisa;
- queda de sessão com mudança pendente: aviso amarelo de pendência, sem erro;
- três usuárias com dados reais (6/6).

## Aviso "Falha ao confirmar dados no Firebase", diagnóstico e pesquisa nas contas da Dona (25/11/2026, v284)

Queixas:
- o aviso "Falha ao confirmar dados no Firebase. As alterações ainda estão pendentes..." aparece sempre, até na tela de login;
- a agenda mostrava EVANDRO com ✅, mas a janela dizia "Agendado" e não tinha VOLTAR;
- a cliente pediu um campo de pesquisa nas Contas pessoais da Dona.

Leitura da produção (só leitura): os 54 agendamentos estão todos como "Agendado", inclusive EVANDRO 25/11 13:00. O "Chegou" existia só no computador da Elaine. As duas primeiras queixas são o mesmo problema: os salvamentos daquele computador falham. O aviso fica preso até um salvamento dar certo, por isso aparece até depois do logout. A tela dela (v282, sem redesenho da agenda) mostrava a mudança local; a janela lia a cópia da nuvem.

A falha não foi reproduzida:
- simulador com a cópia da produção e as três usuárias com as permissões reais;
- regras de `_ts` (até 10 min do servidor) e `_user` (igual ao `erpUser`) imitadas;
- política do navegador comparada nó a nó com as regras (sem diferença);
- logout com mudança pendente, na v282 e na v283.

O emulador oficial precisa de Java, que a máquina de desenvolvimento não tem. Não havia nenhum registro do erro na produção.

Mudanças:
- **Diagnóstico.** Falha de salvamento vai para `erpAudit` (`action: sync_rejected`, `module: salvar`, `entityId` = código, `scope` = mensagem), no máximo uma vez por mensagem a cada 10 min (`_fbReportarFalhaSalvar`). O aviso passa a mostrar o motivo entre parênteses;
- **Sem recarga depois de sair.** `_fbTsOnValue` não roda sem sessão nem durante o logout. Antes, cada gravação de outro computador gerava "Sessão Firebase não autenticada" na tela de login;
- **Pesquisa nas Contas pessoais da Dona.** Campo "Pesquisar conta (ex.: internet)". Filtra os dois imóveis pela descrição, categoria e observação, sem diferenciar acento e maiúscula, e avisa quando a conta existe fora do mês escolhido. O cursor continua no campo enquanto se digita.

Próximo passo: depois de publicar, ler `erpAudit` com `module: salvar` para ver o motivo real das falhas da Elaine.

Testes: `test/server-owned-sync-deletions.test.js`; testes de tela (pesquisa, logout, agenda e três usuárias 6/6).

## Clique perdido na agenda, tela parada, consulta excessiva (25/11/2026, v283)

Queixa: "cliquei sem querer em CHEGOU e não tem como voltar". Os botões existem (VOLTAR na janela e "Voltar" na lista). Leitura da produção: os 55 agendamentos estavam como "Agendado", inclusive o do LUCAS, ou seja, nenhum "Chegou" tinha sido gravado. Revisão geral pedida pelo Mateus, com medições no simulador usando cópia local da produção (só leitura), três navegadores com as permissões reais (elaine, marlene, thais) e o banco simulado ordenando os campos como o Firebase real.

| Problema | Nome técnico | O que acontecia | Correção |
|---|---|---|---|
| Clique desfeito | Atualização perdida (*lost update*) por condição de corrida (*race condition*) | O salvamento espera 0,8 s. Se chegava uma recarga nesse intervalo, a cópia da nuvem era copiada por cima do registro local (`Object.assign(atual,item)`). Teste: 5 de 5 cliques em CHEGOU perdidos | Com mudança pendente, salva antes e recarrega depois. Leitura que pegou mudança no meio não é aplicada. Na mescla, o registro local com `_upd` mais novo fica |
| Tela parada | Dados desatualizados na tela (*stale UI*) | Agenda, afazeres, cheques, vales, EPI, lista de compras, viagens, custo da casa, fluxo, folha e documentos só redesenhavam ao trocar de aba. A guarita marcava "Chegou" e o escritório não via | Essas telas entram em `_fbAtualizarAbaAtivaSilenciosamente` |
| Banco inteiro a cada mudança | Consulta excessiva (*over-fetching*) e efeito manada (*thundering herd*) | Cada mudança fazia todos os computadores baixarem de novo todos os nós (medido: 3.006 KB nos três por um agendamento alterado; banco de 3,2 MB) | Cada nó fica com um ouvinte permanente (`_fbGarantirOuvinte`). O Firebase manda só a diferença e a recarga lê a cópia local (medido: 42 KB, 70 vezes menos). Sair do sistema solta os ouvintes |
| Leitura antes do dado chegar | Ordem de eventos (*event ordering*) | O aviso `_ts` pode chegar antes dos dados (cada caminho vem numa mensagem). Ao ler a cópia local na hora, outro computador não via o material renomeado e, ao salvar, gravava `metais` sem ele | `_fbEsperarDadosAssentarem`: espera 0,2 s e depois 0,15 s sem dado novo (limite 1,5 s) antes de ler |
| Avisos piscando | Redesenho desnecessário (*re-render*) | Toda recarga disparava "funcionários/documentos mudaram" e redesenhava Avisos | Só dispara quando o conteúdo mudou (a primeira carga continua disparando) |

A regravação do mesmo conteúdo, ou escrita redundante (*redundant write*, *write amplification*), em laço entre computadores (*feedback loop*, *write storm*) foi corrigida na v282. Medição na produção depois dela: 0 mudanças de `_ts` em 30 s.

Verificado e sem defeito:
- abrir cada uma das 44 abas não grava nada;
- nenhuma aba parada se redesenha sozinha. A única exceção é chamar `switchTab('lancamento_rapido')`, que não tem painel; nenhum usuário chega a esse estado (o Lançamento rápido abre em `/rapido/`);
- os temporizadores (`setInterval`) não leem nem gravam no banco.

Fica para depois: operações do servidor que leem um nó inteiro (por exemplo, todas as notinhas ao criar uma com crédito antigo, todo o extrato ao conciliar). São pontuais, e melhorar exige índices nas regras do Firebase.

Testes:
- `test/server-owned-sync-deletions.test.js` e `test/silent-firebase-sync-notifications.test.js`;
- testes de tela:
  - clique com outro computador gravando: 5/5 perdidos antes, 0/5 depois;
  - agenda recebendo mudança de outro computador;
  - três usuários reais (6/6; a v282 publicada falha na agenda);
  - tempestade (0);
  - medição de download;
  - estoque e agenda/WhatsApp (12/12).

## Aba Avisos piscando: computadores regravando sem parar (25/11/2026, v282)

Queixa: "a aba Avisos fica dando refresh, piscando direto".

Medição na produção (só leitura, autorizada), com o `_ts` mudando sem parar:

| Horário | Mudanças de `_ts` | Ritmo |
|---|---|---|
| 1ª medição | 290 em 60 s | ~5 por segundo |
| 2ª medição | 48 em 20 s | ~2,4 por segundo |
| 3ª medição | 58 em 15 s | ~4 por segundo |

- `_user` se alterna entre elaine, marlene e thais;
- nenhum dos 73 nós mudou de valor no período. Os computadores regravavam valores idênticos, e o único efeito era o `_ts` novo, que faz os outros recarregarem;
- a aba Avisos se redesenha a cada recarga (evento `erp:alert-source-changed` dos funcionários), por isso piscava.

Reprodução: cópia local do banco (só leitura) no simulador, com o banco simulado ordenando os campos como o Firebase real. Com dois computadores, bastou um salvamento qualquer para começar: 15 gravações de `_ts` em 25 s, todas em `erp/estoque`, 27 por vez, os 27 nomes de `estoqueDeleted`.

Causa, em duas partes:
- **"Apagar" reenviado sempre.** O `fbSalvar` manda `estoque/<nome apagado>: null` (e o mesmo para as outras listas de apagados) em todo salvamento. O filtro `_fbFiltrarJaEnviado` deixava passar todo `null`, mesmo já aplicado na nuvem. O valor não muda, mas a gravação leva um `_ts` novo.
- **Toda recarga virava salvamento.** `_arredondarDinheiro2Casas`, que roda dentro do salvamento, arredondava na memória as notinhas do servidor: 42 delas chegam da nuvem com sobra de centavos, como `1223.6000000000001`. Ele também arredondava os adiantamentos (do servidor) e chamava `saveDB()`, mantendo a gravação pendente. Cada recarga trazia os valores de volta sem arredondar, e o ciclo recomeçava. É o mesmo erro da v279: tela corrigindo dado do servidor.

Correção:
- `_fbFiltrarJaEnviado` não reenvia um `null` cuja base já é `null` (`_fbEnviadoOk[k]==='null'`, gravada por `_fbMarcarEnviado` depois de enviar). Se o registro reaparece na nuvem, `_fbRegistrarBaseConfirmada` troca a base e o apagar volta a ser enviado;
- `_arredondarDinheiro2Casas` ignora notinhas com `_purchaseOperationId` e não mexe mais em `ADT_POR_FORN`.

Testes:
- `test/server-owned-sync-deletions.test.js` (os dois falham sem a correção);
- teste de tela com a cópia da produção: 0 gravações (antes 15 `_ts`/405 gravações em 25 s);
- os testes de tela de estoque (renomear, espaços, dois computadores) e da agenda (12/12).

Depois da publicação, as abas na v281 se atualizam sozinhas quando ficam paradas; abas mais antigas precisam de F5. Para conferir: contar as mudanças de `erp/_ts` por um minuto (deve ser perto de zero com todos parados).

## RODA DE CAMINHÃO sumindo; estoque em dobro ao corrigir espaços; abas antigas avisadas sozinhas (25/11/2026, v281)

Queixa da cliente: "renomeei RODA DE CAMINHÃO para RODA DE CAMINHÃO OU RODA DE CARRO CROMADA; no outro dia apareceram as três; excluí as que estavam sem estoque, renomeei de novo e sumiu, igual à GRANA GROSSA".

Leitura da produção em 25/11 (autorizada):
- a RODA DE CAMINHAO (sem acento) tem 44,5 kg pela notinha T225 (IRIVALDO, 17/11);
- a Elaine excluiu "RODA DE CAMINHAO OU RODA DE CARRO CROMADA" em 23/11 às 16:33, e a EVELIN excluiu "RODA··DE CAMINHAO OU RODA DE CARRO CROMADA" (com **dois espaços**) em 25/11 às 09:06. As duas exclusões passaram como "sem movimento", com o registro vazio que o sistema cria sozinho. Ou seja, o vínculo com a RODA DE CAMINHAO (e os 44,5 kg) já não existia;
- de manhã, nem o nome antigo nem o novo estavam no estoque, os dois estavam na lista de apagados, e só a RODA aparecia;
- `erp/_appBuild` estava em v276, embora o site já estivesse na v280: nenhum administrador tinha aberto o sistema desde 24/11, e as abas antigas nunca receberam o aviso de versão;
- nenhum outro material com movimento estava sumido.

Os dias 23 e 24 passaram por versões com as listas de apagados somadas entre computadores (até v276) e com a troca de nome que não levava os quilos (antes da v271). Com o código da v280 a sequência da cliente funciona no teste de tela, com um ou dois computadores abertos.

Correção dos dados (gravação autorizada, com cópia salva antes):
- `erp/estoque/RODA DE CAMINHAO OU RODA DE CARRO CROMADA` recriado zerado, igual ao cadastro original no snapshot de 24/11, com `nomesAnteriores: ["RODA DE CAMINHAO"]`. Ele volta a mostrar os 44,5 kg da T225;
- o nome entrou em `erp/metais`;
- as duas grafias do nome saíram de `erp/estoqueDeleted` (agora 27 nomes). A RODA DE CAMINHAO continua lá, porque virou nome antigo;
- `erp/_appBuild` = v280, para que as abas antigas mostrem o aviso.

Defeitos de código encontrados e corrigidos:
- **Estoque em dobro ao corrigir espaços ou maiúsculas.** Renomear "RODA··DE CAMINHAO" para "RODA DE CAMINHAO" (ou "latinha" para "LATINHA") apagava o nome antigo só no navegador. A nuvem ficava com os dois registros, e no F5 o estoque dobrava (teste de tela: 30 kg viravam 60). Agora o registro antigo sai da nuvem (`erp/estoque/<antigo>`), com aviso se a gravação falhar.
- **Nome com espaço repetido.** Criar e renomear material gravam com um espaço só (`replace(/\s+/g,' ')`). A marca de apagado (`_normalizarTombstoneEstoque`) passou a comparar sem diferença de espaços, como a chave do estoque já fazia. "Novo material" acusa repetido também quando só muda espaço ou maiúscula. A produção não tinha nenhum material ativo que essa comparação escondesse.
- **Renomear não ficava registrado.** Agora entra no Histórico como "Estoque / Renomeado" (sem botão de restaurar).
- **Aba antiga sem aviso.** O aviso de versão dependia de um administrador abrir a versão nova, e só começava quando a sessão era restaurada, não num login novo. O build passou a gerar `version.json` com o `_APP_BUILD`. Cada aba consulta esse arquivo (20 s depois de abrir, a cada 3 min e quando a aba volta a ficar visível). Se houver versão nova, mostra o aviso vermelho e recarrega sozinha quando a tela está parada: 1 min sem uso, sem janela aberta, sem campo em edição e sem gravação pendente.

Testes:
- `test/stock-weighing-double-count.test.js`;
- testes de tela:
  - corrigir espaços não dobra o estoque;
  - renomear com dois espaços, com o nome de um espaço já apagado, mostra os 44,5 kg antes e depois do F5;
  - dois computadores abertos;
  - aviso e recarga da aba antiga (4/4);
  - mesma versão: sem aviso nem recarga.

## Agenda: WhatsApp do cadastro, fornecedor excluído na lista, Fornecedor como padrão (25/11/2026, v280)

Queixas da cliente sobre a agenda (`public/modules/phase1/phase1-agenda.js`, que substitui a janela de `app-agenda.js`):
1. "Cada vez que encaminho o lembrete, pede o número. O Silvio tem o número no cadastro e não puxa."
2. "Ao agendar, aparecem BM SUCATA e BM SUCATAS (e THIAGO HANSEN e THIAGO LEANDRO HANSEN OLIVEIRA), mas em Fornecedores só tem um."
3. "Todo agendamento é de fornecedor, mas o tipo vem sempre em Cliente."

Leitura da produção (só leitura, autorizada) em 25/11:
- o WhatsApp do Silvio (F010) está no campo `wpp` do cadastro; `tel` está vazio;
- BM SUCATAS (F510) e THIAGO HANSEN (F042) são fornecedores excluídos: o registro continua em `erp/fornecedores` e o código está em `erp/fornDeleted`;
- os 51 agendamentos são de fornecedor, e já existia um agendamento em BM SUCATAS.

Causas:
- `phoneFor` só olhava `tel`, `telefone` e `celular`;
- a agenda completava a lista com uma leitura direta de `erp/fornecedores` (para mostrar cadastro novo de outro computador sem F5) e não tirava os excluídos;
- `enhanceModal` fixava `type.value='Cliente'`.

Correção:
- o telefone vem de `wpp`, `whatsapp`, `tel`, `telefone` ou `celular`, primeiro no tipo do agendamento (fornecedor ou cliente) e só entre os fornecedores ativos;
- quando o cadastro não tem número, a agenda pede uma vez e guarda em `whats` no agendamento. Ele vai para a nuvem com o resto da agenda e vale para os próximos lembretes da mesma pessoa, em qualquer computador. Número sem DDD (o "47" que já vem escrito) é recusado, em vez de abrir `wa.me/47`;
- a leitura direta tira os fornecedores de `FORN_DELETED`, a mesma regra da tela de Fornecedores (`getFornAtivos`);
- a janela abre em Fornecedor; Cliente continua disponível;
- o mesmo campo `wpp` passou a valer no número já preenchido ao enviar a notinha pelo WhatsApp (`wpp-phone`), no WhatsApp da Ficha do fornecedor, no compartilhamento da Ficha do cliente (`phase1-commercial.js`) e na agenda antiga (`_agdTelefonePor`).

Testes:
- `test/erp-critical-integrations.test.js`;
- teste de tela (12/12) com os dados da produção. Com o código antigo dá 2/12: abre em Cliente, não acha o WhatsApp do Silvio, aceita "47" e pede o número toda vez.

## Cliente novo nascendo escondido; adiantamento reescrito pela tela (24/11/2026, v279)

Achado na revisão. Excluir um cliente ou juntá-lo em outro grava `erp/clientes/<código>: null` e `erp/clientesDeleted/<código>: true`. O próximo código (`nextCustomerCode`) olhava só os clientes que sobraram. Quando o cliente excluído era o de código mais alto, por exemplo juntar o cadastro duplicado mais novo no antigo:
- o cliente seguinte recebia o mesmo código e já nascia na lista de excluídos. O servidor e as telas não o mostravam;
- todo cadastro depois disso falhava com "Outro cadastro foi feito ao mesmo tempo. Tente de novo.", porque o código calculado já existia.

Correção: `createOne` (`server/modules/customers/application/customer-registry.ts`) reserva também os códigos de `clientesDeleted`, como o cadastro de fornecedores já fazia com `fornDeleted`.

Um cliente que já tenha nascido escondido continua escondido: o registro existe em `erp/clientes` com o mesmo código de `erp/clientesDeleted`. Para achar, é preciso ler esses dois nós na produção.

Teste: `test/customer-registry.test.js` exclui o C003 e junta o C002 no C001. Os próximos cadastros recebem C004, C005 e C006, sem erro. Sem a correção, o teste falha.

**Saldo inicial no juntar e no renomear.** Juntar ou renomear grava o saldo inicial no nome do cliente principal. Gravava sem tirar esse nome da lista antiga `fcSaldoIniDeleted`, que as telas aplicam ao carregar, e o saldo somado podia sumir da ficha. Agora as duas ações tiram o nome da lista, como "Saldo inicial" já fazia (`openingBalanceTombstoneCleared`, usado também em `client-credits.ts`). Teste em `test/customer-registry.test.js`, com a lista nos dois formatos.

**Adiantamento que a tela reescrevia.** Duas correções antigas da tela mudavam adiantamentos só no navegador, a cada vez que a lista ou a Ficha abria:
- `_adtCorrigirDataCompensacaoParcial` trocava a data de "Compensação parcial – CP dd/mm/aaaa" pela data escrita na observação;
- `adtCorrigeEmpresa` apagava a empresa marcada `_empresaAuto` e a empresa principal de adiantamento de banco "terceiro".

Desde que o servidor grava os adiantamentos, essas mudanças nunca chegavam à nuvem. A tela mostrava uma coisa e o servidor tinha outra. Corrigir a data dessa compensação parecia não salvar, e editar ou excluir esses adiantamentos falhava com "O adiantamento foi alterado por outra sessão. Atualize antes de salvar.", porque a tela mandava a cópia alterada como "o que eu vi". As duas foram removidas, e a tela mostra o que está gravado. A empresa se troca pela coluna Empresa; o servidor tira o `_empresaAuto` nessa hora.

Testes:
- `test/server-owned-sync-deletions.test.js`;
- teste de tela (5/5) com a função real do servidor. Antes da correção dava 0/5: data errada na tela, edição e exclusão recusadas.

## Lista de apagados do estoque vazia na nuvem (24/11/2026, v278)

Defeito da v277, achado na revisão. Quando o último nome sai de `erp/estoqueDeleted` (alguém recria ou restaura o único material apagado), a transação grava uma lista vazia e o Firebase apaga o nó. A leitura (`_lerErpSemPesados`) descarta nós vazios, então os carregadores não chamavam `_estoqueTombstonesDaNuvem`. O computador que estava aberto ficava com a marca antiga:
- o material recriado continuava escondido nele sem F5;
- ao salvar qualquer coisa, ele gravava `metais` sem o material (o nome só voltava pelo cadastro do estoque).

Correção:
- `_lerErpSemPesados` guarda em `d._lidos` todo nó lido com sucesso, inclusive os vazios;
- os dois carregadores usam `_fbNoLido(d,'estoqueDeleted')`. Nó lido e vazio limpa a marca local; nó sem permissão de leitura não mexe nela;
- excluir material lê a lista da nuvem com `_nomesTombstoneEstoque` (aceita lista ou objeto, compara sem diferença de maiúsculas);
- se a transação da lista de apagados falhar ao recriar ou renomear, aparece um aviso para conferir a internet e salvar de novo.

Testes:
- `test/stock-weighing-double-count.test.js` (nó vazio conta como lido e limpa a marca);
- `test/matriz-estoque-aniversarios-regression.test.js`;
- teste de tela (8/8): o computador B aberto com MEDALHA apagada passa a mostrar a MEDALHA recriada em outro computador sem F5, esquece a marca, salva sem apagar nada da nuvem e continua igual depois do F5;
- os testes de tela de estoque da v277.

## Material que some e volta (MEDALHA / GRANA GROSSA); WhatsApp Web (24/11/2026, v277)

**Material sumindo.** A cliente: "já criei o item umas 3 vezes e ele fica sumindo; era MEDALHA, editei para GRANA GROSSA, sumiram os dois, depois a MEDALHA apareceu e agora sumiu de novo". Leitura (só leitura, autorizada) da produção:
- `erp/metais` tem MEDALHA;
- `erp/estoque` tem MEDALHA, sem `nomesAnteriores`;
- `erp/estoqueDeleted` tem **GRANA GROSSA**;
- o histórico mostra que em 23/11 às 12:26 a Elaine excluiu "GRANA GROSSA" ("Material sem movimento removido do catálogo"), durante uma limpeza do cadastro. A GRANA GROSSA estava zerada porque, antes da v271, renomear não levava os quilos.

Causa: a lista de nomes apagados do estoque (`estoqueDeleted`) era **somada** entre os computadores e gravada inteira pelo `fbSalvar` de cada um. Criar de novo ou renomear para um nome apagado tirava o nome só da lista local (`_estoqueLimparExclusao`). Os outros computadores mandavam a lista deles de volta e o nome voltava a ser apagado. Renomear marcava o nome antigo como apagado só localmente. O resultado era o pingue-pongue: some um, some o outro, volta.

Correção:
- ao carregar, a lista local passa a ser **a da nuvem** (`_estoqueTombstonesDaNuvem`), sem somar a local. Uma marca que só existia num computador deixa de esconder material;
- `fbSalvar` não grava mais `estoqueDeleted` inteiro;
- as mudanças vão direto para a nuvem por transação (`_estoqueTombstoneNuvem`): excluir material (já era assim), renomear (o nome antigo entra e o novo sai) e criar ou reaproveitar um nome apagado (sai da lista).

**Depois de publicar, todos os computadores precisam de F5.** Uma aba com versão antiga ainda grava a lista inteira e pode apagar de novo a GRANA GROSSA. No computador dela, a MEDALHA volta a aparecer (a marca era só local). Para ficar com o nome GRANA GROSSA: Editar na MEDALHA, nome GRANA GROSSA, Salvar. Os quilos vão junto (v271) e a GRANA GROSSA sai da lista de apagados na nuvem.

**WhatsApp Web.** A Agenda (e todo o sistema) abria o WhatsApp por `wa.me`, que chama o aplicativo instalado. No computador da cliente, o aplicativo é um WhatsApp separado, só para comprovantes. Ela pediu a opção da outra agenda: aplicativo ou Web. Novo:
- `whatsapp-format.js` guarda a escolha por computador (`localStorage` `erp_whatsapp_modo`);
- no modo Web, troca todo `wa.me` / `api.whatsapp.com/send` aberto pelo sistema por `https://web.whatsapp.com/send?phone=…&text=…`, sempre na mesma aba (`erp_whatsapp_web`);
- a escolha fica na Agenda de Entregas: "Abrir WhatsApp no: Aplicativo do computador / WhatsApp Web".

Testes:
- `test/whatsapp-web-mode.test.js`;
- `test/stock-weighing-double-count.test.js` (lista de apagados segue a nuvem);
- teste de tela do caso dela (7/7): MEDALHA marcada só no computador dela aparece; renomear para GRANA GROSSA (apagada pela Elaine) funciona e corrige a nuvem; navegador limpo e F5 mostram o mesmo; salvar não regrava a lista;
- os testes de tela de estoque anteriores.

## Fornecedor devolveu o adiantamento (24/11/2026, v276)

Caso Jeferson Serafim Borba. O adiantamento de R$ 15.000,00 foi usado em R$ 9.044,70 no T206, e a Ficha mostrava "Fornecedor deve R$ 5.955,30". Ele devolveu esse dinheiro, e a cliente perguntou como lançar. Não havia como:
- adiantamento usado em parte não pode ser editado nem excluído ("já compensado");
- não existia ação de devolução.

Os R$ 5.955,30 ficavam presos como dívida do fornecedor.

Novo:
- **Servidor** (`changeAdvance` com `action: 'refund'` / `'refund-undo'`, mesmo endpoint `advance-change`, mesma trava do fornecedor e registro da operação):
  - devolução total: o adiantamento vira "Quitado", com `valorDevolvido`, `dataDevolucao`, `bancoDevolucao`/`bancoDevolucaoNome` e `movDevolucaoId`;
  - devolução parcial: a parte devolvida vira um registro próprio (`origem: 'devolucao'`, `adiantamentoOrigem`) e o resto continua livre;
  - com banco escolhido, cria a **entrada** no extrato (`LB-DEV-…`, `source: 'advance-refund'`); "Dinheiro" não cria lançamento de banco;
  - desfazer volta tudo e apaga a entrada (com `lancBancoDeletedV2`);
  - recusa devolver adiantamento já usado e valor maior que o que sobrou;
  - recusa desfazer o resto se ele já foi usado depois;
  - editar ou excluir adiantamento com devolução registrada é recusado (`ADVANCE_REFUNDED`), para a entrada do banco não ficar solta.
- **Ficha do fornecedor:** botão **↩ Devolvido** na linha do adiantamento livre. Ele abre uma janela com o valor (já preenchido com o que sobrou), a data e onde o dinheiro entrou (bancos ou "Dinheiro"). A Ficha ganha a linha "Devolução do adiantamento X" (+ valor, situação "Recebido", botão Desfazer) e o saldo fecha. A parte devolvida aparece como "Parte do adiantamento X…, devolvida pelo fornecedor", e o valor total do adiantamento mostra "R$ … devolvido". O "Total pago" desconta a devolução.
- **Fluxo de caixa:** a devolução desconta da linha de adiantamentos no mês em que foi recebida.

Testes:
- `test/advance-refund.test.js` (total com banco, desfazer, parcial em dinheiro, recusas, editar e excluir travados);
- teste de tela com o caso Jeferson (7/7): devolução, saldo quitado, extrato do banco, F5 e desfazer.

## As duas fichas do cliente davam saldos diferentes (24/11/2026, v275)

A cliente notou que há duas fichas do cliente e "uma não puxa a outra":
- a aba **Ficha do Cliente** (botões com os clientes; extrato em `_fcMovimentos`);
- a **Ficha** que abre pela aba Clientes (janela, `fcRenderFicha`, com editar e excluir por linha).

A aba ignorava os lançamentos manuais da ficha (`fcLanc`: entrega, depósito, cheque devolvido, reembolso) e o saldo anterior (`fcSaldoIni`). Também contava cheque devolvido como pago. Com isso, o mesmo cliente tinha saldos diferentes nas duas telas.

Correção (`_fcMovimentos`):
- a aba soma os lançamentos manuais, menos os "ainda não pago", com a etiqueta "Lançamento";
- soma o saldo anterior, com a etiqueta "Saldo inicial" (positivo é crédito do cliente, negativo é dívida, como na janela);
- não conta o cheque devolvido, que aparece como "(devolvido, não conta)".

Os cheques do "Cheques a compensar" com o nome do cliente continuam só na aba, como antes. O teste de tela tem venda, adiantamento, cheque bom e devolvido, entrega e depósito manuais, um "ainda não pago" e saldo anterior. As duas telas mostram "cliente deve R$ 850,00" (4/4).

**Saldo anterior lançado duas vezes (caso Anderson):** ela lançou o saldo anterior como "Adiantamento (crédito)" e ele foi gravado duas vezes, provavelmente por clique duplo, que a v272 já impede. Não é defeito de cálculo. Para apagar o repetido: aba Ficha do Cliente → sub-aba "💳 Adiant/Cheques (detalhe)" → 🗑️ num dos dois adiantamentos de R$ 43.966,44 do Anderson. Também dá pela Ficha da aba Clientes, no 🗑️ da linha. A exclusão só é recusada se o adiantamento já foi usado numa venda.

## Estoque mais rápido; Painel contava material repetido duas vezes (24/11/2026, v274)

**Desempenho.** A tela do Estoque e o Painel calculavam cada material varrendo todas as notinhas e vendas: 110 materiais vezes todas as notinhas. Medido com 3.000 notinhas, 500 vendas e 110 materiais:
- v269: cerca de 1 s;
- v271: 1,6 s (a tradução pelo nome atual em cada item pesou).

A tela é redesenhada a cada atualização da nuvem. Agora `_estoqueTotaisPorChave` soma entradas (notinhas e pesagens no estoque), saídas (vendas e entregas da Ficha do Cliente) e nomes antigos numa passada só: **21 ms**, com o mesmo resultado (teste compara com o cálculo material por material). Edição, exclusão de material e estoque da venda continuam usando o cálculo de um material só.

**Painel → estoque total contava em dobro.** O Painel percorria o cadastro do estoque (`ESTOQUE_DB`), que ainda guarda a variante "latinha" (v266) e pode guardar um nome antigo de material renomeado (v271). Cada chave somava os mesmos quilos. Exemplo do teste: LATINHA 1.000 kg + MEDALHA/GRANA GROSSA 50 kg mostrava 2.100 kg em vez de 1.050 kg. Agora as chaves são agrupadas pelo nome atual, somando os ajustes manuais, como na tela do Estoque.

**Revisado e sem defeito:**
- tratamento de erro das chamadas ao servidor nas telas antigas (avisam a cliente; só a migração de documentos registra no console);
- excluir pela Ficha do fornecedor a "Parte do adiantamento" encontra os pagamentos e oferece desfazer.

Testes:
- `test/stock-weighing-double-count.test.js` (uma passada só igual a material por material, com nome antigo e variante);
- teste de tela do Painel (3/3);
- os 8 testes de tela de estoque anteriores.

## Revisão: pesagem de venda na lista de compra; varredura de telas (24/11/2026, v273)

**Varredura de telas:** no navegador simulado, com compra, venda, adiantamento, cheque e lançamento de banco de exemplo, abri as 44 abas e as 13 janelas de lançamento. Fiz isso como administradora e como secretária, com menos permissões. Não apareceu nenhum erro de JavaScript.

**Pesagem de venda podia virar notinha de compra.** A pesagem de venda (`tipo: 'venda'`) fica "Aguard. Preço" e finalizada, como a de compra. As listas de pesagens para lançar compra filtravam só por situação:
- Compra de Sucata → Pesagens (`csRenderPesagens`);
- lista por fornecedor;
- fila do pedido de compra;
- `RoadWeighingDomain.isReadyForPurchase`.

No fluxo normal da rodoviária a marca `_rodEntrada` tirava a pesagem de venda dessas listas. Mas "Remover da fila" do Balanceiro limpa essa marca, e aí a pesagem de venda aparecia para virar compra. Correção:
- as listas acima ignoram `tipo: 'venda'`;
- abrir uma pesagem de venda como compra avisa que ela fecha em Vendas → Pesagens a fechar;
- o servidor (`createPurchaseOrder`) recusa pesagem de venda como origem (`SOURCE_IS_SALE`).

Testes: `test/stock-weighing-double-count.test.js` (servidor recusa pesagem de venda). Varredura de telas como administradora e como secretária, sem erros.

## Revisão: botão de excluir pesagem que nunca funcionava; clique duplo (24/11/2026, v272)

Segunda varredura, agora por outros tipos de defeito.

Corrigidos:
- **Balanceiro → Histórico → excluir pesagem:** o botão pedia a senha da administradora e sempre terminava em "Confirmação administrativa segura indisponível" (a confirmação por senha no navegador tinha sido desligada por segurança). Era um beco sem saída. Agora `balExcluirTicket`:
  - exclui de verdade a pesagem solta (aguardando preço ou de saída), com confirmação;
  - se a pesagem já virou notinha, explica que é preciso excluir a notinha primeiro (a pesagem volta para "Aguardando preço");
  - se a pesagem está numa venda, manda excluir a venda primeiro;
  - se o ticket é uma notinha, manda usar o Histórico de compras.
- **Clique duplo:** as funções que gravam pelo servidor no sistema antigo (fornecedores, clientes, contas a receber, créditos de cliente, cheques de fornecedor, contas a pagar, saldo de fornecedor, bancos, vendas) geravam uma operação nova a cada clique. Dois cliques rápidos podiam gravar duas vezes. O adiantamento de cliente, por exemplo, não travava o botão. Agora passam por `_pedidoUnico`: enquanto um pedido está em andamento, outro igual (mesmo conteúdo, qualquer `operationId`) recebe a mesma resposta. Pedidos diferentes, ou o mesmo pedido depois que o primeiro terminou ou falhou, seguem normalmente.

Visto e sem defeito:
- data de "hoje" (`_hojeISO` usa o horário local, sem pular para o dia seguinte depois das 21h);
- ordenação por data das despesas, viagens, combustível, tanque, EPI e manutenção (a data fica em aaaa-mm-dd);
- campos de dinheiro do sistema antigo (são numéricos ou usam leitor próprio de vírgula);
- adiantamento de fornecedor (já travava o botão).

Testes: `test/request-coalescing.test.js`. Testes de tela: exclusão no Balanceiro (5/5) e clique duplo (4/4).

## Renomear material: o nome antigo voltava com os quilos (24/11/2026, v271)

A cliente renomeou MEDALHA para GRANA GROSSA (Estoque → Editar → Nome do material). Depois do F5, "sumiu a grana grossa e voltou a medalha": GRANA GROSSA ficou com 0 kg e MEDALHA voltou com os quilos.

Causa: renomear mudava só o cadastro (`METAIS`/`ESTOQUE_DB`). As notinhas, vendas e entregas continuavam com o item "MEDALHA". O estoque soma pelo nome do item, então os quilos continuavam em MEDALHA. A recuperação de materiais com movimento (`_recuperarMateriaisComMovimento`) e `_garantirMetalCadastrado` (venda salva) recriavam MEDALHA. Reproduzido no teste de tela.

Correção (app-core):
- **Renomear guarda o nome antigo** em `ESTOQUE_DB[novo].nomesAnteriores`, junto com os nomes anteriores do material antigo, para valer em renomes em cadeia. Esse campo vai para a nuvem com o estoque.
- O cálculo do estoque (`getEntradasMaterial`, `getSaidasMaterial`, inclusive entregas da Ficha do Cliente, e `_vendaEstoqueDisponivel`) usa `_chaveEstoqueComAlias`: item "MEDALHA" conta em GRANA GROSSA.
- A lista de materiais (`_dedupeMetais`, `_mergeMetaisRemoto`, tabela do estoque) tira o nome antigo quando o novo existe (`_semNomesAntigos`). A recuperação e `_garantirMetalCadastrado` não recriam o nome antigo.
- As tabelas de preço de fornecedor e de cliente levam o preço do nome antigo para o novo (`_renomearMaterialNosPrecos`).
- **Renomear para um material que já existe junta os dois**: estoque inicial e saídas manuais são somados.
- "Novo material" com um nome que virou outro avisa: "O material MEDALHA foi renomeado para GRANA GROSSA…".
- Mudar só maiúsculas e minúsculas no nome não marca mais o material como excluído. Antes, a marca de exclusão (que ignora maiúsculas e minúsculas) apagava o próprio material.

**Para a cliente consertar depois de atualizar:** no Estoque, Editar na MEDALHA, trocar o nome para GRANA GROSSA e salvar. Se GRANA GROSSA já existe, os dois viram um só, com os quilos somados.

Testes:
- `test/stock-weighing-double-count.test.js` (renomear: entradas, saídas, entregas, lista e preços);
- teste de tela do renomear (7/7);
- teste de tela de juntar com material existente (4/4), com F5.

## Revisão geral: contas a pagar que sumiam, data da notinha, saldos de centavos (23/11/2026, v270)

Varredura pelos tipos de defeito que mais apareceram com a cliente. Achados e corrigidos:

- **Vale-transporte (Avisos → Vale-transporte)** criava as contas a pagar só no navegador (`CONTAS_PAGAR.push` + `saveContasPagar`). Desde a v242 só o servidor grava contas a pagar, então elas não iam para a nuvem e sumiam no F5. Agora usa `erpPayablesRequest({action:'create', …, installments})`, com origem nova `vale_transporte`. O valor do vale continua salvo no funcionário. Se a criação falha, a tela avisa.
- **Contas fixas → "Gerar mês"** (phase1-finance) tinha o mesmo defeito. Agora cria pelo servidor com origem `conta_fixa` e vínculos `fixedId`/`fixedMonth`, para o aviso "já gerada neste mês" continuar funcionando. O servidor passou a aceitar essas duas origens e os dois vínculos (`PAYABLE_ORIGINS`, `LINK_FIELDS`).
- **Data da notinha:** o extrato, o canhoto e a Ficha mostram o campo `data`. Mudar a "Data da compra" na edição só mudava `dataCompra`, e essas telas continuavam com a data antiga. Agora a edição atualiza também `data`. O "Corrigir data" antigo do Detalhe da compra mudava `data` só no navegador (voltava no F5). Para notinhas confirmadas pelo servidor, ele agora manda usar Editar.
- **Ficha do fornecedor:** o saldo corrido somava números com casas flutuantes e podia mostrar "você deve R$ 0,00" em vez de "quitado". Agora é arredondado para centavos, também no quadro "Saldo atual".
- **Estoque:** material com saldo negativo e preço 0 mostrava "R$ -0,00" no valor total.

Visto e sem defeito:
- criação de compra nova (a conta provisória local é trocada pelas do servidor);
- Ficha do cliente (já usa tolerância);
- nome de cliente nas vendas (já compara normalizado);
- formulário antigo de compra (o `om('compra')` é desviado pelo módulo novo).

Visto e deixado como está:
- `desmarcarCompraPaga` só vale para notinhas antigas com marca manual de pago (`_pagoUndo`), que nenhum código cria mais;
- mensagens de casos raros que dizem "solicite conciliação".

Testes:
- `test/payable-registry.test.js` (vale-transporte e conta fixa no servidor);
- `test/server-owned-payables-client.test.js` (as duas telas não criam conta só no navegador);
- `test/purchase-order-history-and-cheques.test.js` (data);
- teste de tela do vale-transporte: 3 contas criadas e mantidas depois do F5.

## Estoque zerado aparecia "OK" ou "-0.0 kg NEGATIVO" (23/11/2026, v269)

Depois de zerar os cobres, a tela mostrou:
- COBRE MEL com "0.0 kg" e situação OK;
- COBRE MISTO com "-0.0 kg", "R$ -0,00" e NEGATIVO.

As entradas têm mais casas do que a tela mostra (27.285,36 aparece como 27285.4). A cliente digitou nas saídas o número da tela, e sobraram ou faltaram 0,04 kg. A coluna mostra uma casa, mas a situação e o valor usavam o número exato.

Correção (`renderEstoque` e `editEstoque`): saldo com menos de 0,05 kg para mais ou para menos conta como zero. É o que a tela já mostrava como "0.0". Situação, valor total e o "Saldo atual" da edição usam esse número. Um saldo de verdade de 0,1 kg continua OK. O campo "Quanto tem no pátio agora?" (v268) usa as entradas exatas e não deixa essa sobra.

Teste de tela (5/5): COBRE MEL e COBRE MISTO com 0,04 kg de diferença aparecem ZERADO; um material com 0,1 kg continua OK; a edição mostra 0.0 kg.

## Estoque: "Quanto tem no pátio agora?" para acertar ou zerar (23/11/2026, v268)

A cliente perguntou como zerar o estoque de cobre: "estou colocando em saída mas não zera". Na edição do estoque, o campo "Saídas manuais adicionais" **substitui** o total lançado à mão, não soma. O saldo do quadro também não mudava enquanto ela digitava. E quando o saldo está negativo (vendeu mais do que entrou com aquele nome), colocar saída deixa ainda mais negativo. Não era defeito de cálculo, mas o campo enganava.

Melhoria (`editEstoque` no app-core):
- campo novo no topo, **"Quanto tem no pátio agora? (kg)"**. Ela digita o peso contado (0 para zerar) e a tela calcula sozinha (`_eeUsarSaldoReal`):
  - se precisa tirar, acerta "Saídas manuais";
  - se precisa pôr (saldo negativo), zera as saídas manuais e sobe o "Estoque inicial";
- o quadro mostra "Saldo atual" e "Depois de salvar" e se atualiza enquanto ela digita (`_eeAtualizarSaldo`);
- o rótulo virou "Saídas manuais (kg) — é o total lançado à mão, não soma com o que já estava";
- a conta considera os ajustes das variantes antigas do mesmo nome (ex.: latinha), como a tabela da v266.

A tabela de preços do fornecedor usa a mesma lista de materiais que a v266 limpa. A "latinha" repetida some dela quando a v266 estiver publicada e a página for recarregada.

Teste de tela (8/8):
- zerar COBRE com saldo positivo;
- zerar FERRO com saldo negativo (sobe o inicial);
- continua zerado depois do F5;
- tabela de preços com uma LATINHA só.

## Usar o adiantamento sem perder o que foi digitado; quadro Pagamento em linguagem simples (23/11/2026, v267)

A cliente perdeu quatro vezes o que tinha digitado na notinha da T750: tirou a varredura e escreveu observações, clicou "Usar adiantamento nesta compra", e a notinha reabriu sem as mudanças. A confirmação avisava, mas ela não lia, e o caminho certo (salvar, abrir de novo, compensar) era longo.

Melhorias (purchase-order.js):
- **Salvar antes de mexer no financeiro.** Ao abrir a edição, a tela guarda uma assinatura do formulário (`editFormSignature`: itens, desconto, frete, observações, ordem, datas, fornecedor). "Usar adiantamento nesta compra", "Usar da mais antiga para a mais nova" e "Tirar desta compra" comparam com ela (`editFormDirty`). Se houver mudança não salva, perguntam uma vez ("Você mudou esta notinha e ainda não salvou… Salvar agora e continuar?"), salvam pelo caminho normal (`phase4PurchaseSave({skipAdvanceOffer:true})`, que agora devolve `true` quando grava) e depois seguem com a confirmação de sempre, já com os valores novos. Sem mudança, nada muda. Saiu o aviso "Alterações… serão descartadas".
- **Quadro Pagamento na edição.**
  - A caixa "Adiantamentos / abatimentos" mostrava R$ 0,00 quando o adiantamento tinha sido usado depois do fechamento. Na edição ela vira **"Já descontado ou pago"**, com total menos saldo.
  - O texto técnico ("Histórico financeiro do pedido já registrado… Outras baixas ou ajustes… Saldo original… exigem conciliação") virou: "Esta notinha já está lançada. Já descontado ou pago: R$ X (no fechamento / depois do fechamento). Falta pagar: R$ Y. Se você mudar os itens, só a diferença do total vai para Contas a Pagar: nada é pago ou descontado de novo sozinho."

Teste de tela (5/5):
- notinha com varredura tirada e observação não salvas: "Usar adiantamento" salva e compensa o total novo, sem perder nada;
- quadro com "Já descontado ou pago";
- notinha sem mudança: só a confirmação de sempre.

## Saldo devedor anterior com o valor de antes; material repetido "latinha" (23/11/2026, v266)

**Notinha (T750).** A cliente descontou R$ 69.519,42 de uma sobra de adiantamento de R$ 131.977,80. Era o adiantamento de R$ 150.093,96, já usado em R$ 18.116,16 na T353. A impressão mostrava a linha "Saldo devedor anterior" com "—" no valor total e só os R$ 69.519,42 abatidos. Os R$ 131.977,80 não apareciam em lugar nenhum. Esse "—" foi decisão minha na v263, e escondia a informação. Agora:
- o resumo mostra "Saldo devedor anterior R$ 131.977,80" e "Saldo devedor anterior descontado nesta compra R$ 69.519,42". Quando a sobra é usada inteira, continua a linha única "Saldo devedor anterior descontado";
- a tabela mostra os R$ 131.977,80 na coluna de valor total.

O valor de antes vem do recibo de fechamento (aplicado + pendente). Para uso depois do fechamento, é o valor original do adiantamento menos o usado em outras compras até a data (`printAdvanceUsedElsewhereAmount`).

**Estoque: "LATINHA" e "latinha".** Uma venda com o item digitado "latinha" fez o sistema criar um segundo material. A recuperação de materiais com movimento (`_recuperarMateriaisComMovimento`) e `_garantirMetalCadastrado` comparavam o nome diferenciando maiúsculas de minúsculas. O cálculo do estoque não diferencia, então as duas linhas contavam a mesma entrada (38.173,7 kg) e o total ficava inflado. Excluir "latinha" era recusado e, se fosse liberado, apagaria também "LATINHA", porque a marca de exclusão não diferencia maiúsculas de minúsculas. Correção:
- os dois pontos acima não criam mais variante de maiúsculas e minúsculas;
- `_metaisSemVariantes` limpa a lista ao carregar, ao mesclar com a nuvem e em `_dedupeMetais`, mantendo a versão em maiúsculas;
- a tabela do estoque mostra uma linha por material e soma os ajustes manuais (inicial e saídas) das variantes antigas.

A mensagem de exclusão falava em "solicite sua inativação", opção que não existe. Agora diz que o material tem entradas ou saídas e não pode ser excluído.

**Não é defeito (é o jeito de usar):** "Usar adiantamento nesta compra" reabre o pedido e descarta o que não foi salvo. A confirmação avisa. O caminho é salvar primeiro e depois usar o adiantamento. Para corrigir uma notinha já compensada:
- se a correção não deixa o total abaixo do que foi compensado, basta editar e salvar;
- se deixa, clicar **Desfazer** no quadro amarelo (o que foi digitado fica), salvar, e o sistema pergunta se quer usar o adiantamento de novo.

Testes:
- `test/purchase-order-print.test.js` (caso T750);
- `test/stock-weighing-double-count.test.js` (variantes);
- teste de tela do estoque com LATINHA/latinha (4/4) e os de estoque anteriores.

## Notinha lista os adiantamentos usados depois do fechamento (23/11/2026, v265)

Caso André Felipe de Lima (T787, R$ 45.993,05). Ela lançou a notinha sem adiantamento e depois usou "Usar adiantamento nesta compra" com R$ 15.000,04 e R$ 10.000,00. A impressão mostrava só "Pagamentos registrados após o pedido: 23/11 Compensação de adiantamento R$ 25.000,04". Na do Ismael, em que os adiantamentos foram usados no fechamento, a tabela "Adiantamentos e abatimentos desta compra" mostrava cada um. A cliente esperava a mesma coisa.

Correção (purchase-order.js):
- O pagamento de Contas a Pagar guarda `adtUsos` (cada adiantamento e o valor usado). `printLaterAdvanceRows` lê esses dados das contas da notinha. Cada adiantamento entra na mesma tabela, com data, forma e valor total do adiantamento, e com "Adiantamento (usado em dd/mm/aaaa)" na origem. O rodapé vira "Total de adiantamentos abatidos (depois do fechamento)" ou "(no fechamento e depois)".
- A regra da v263 vale também aqui. Vira "Saldo devedor anterior" o adiantamento que já tinha sido usado em outra compra até a data da compensação (`printAdvanceUsedElsewhere`: recibo de fechamento de outra notinha ou `adtUsos` de outra conta). Também vira o que é anterior à última notinha que usou adiantamento. O resto é adiantamento novo, com o valor total.
- A compensação detalhada não se repete em "Pagamentos registrados após o pedido". Nessa lista fica só a parte paga em dinheiro. Pagamentos antigos sem `adtUsos` continuam como antes.

Testes: `test/purchase-order-print.test.js`, com o caso André e o caso T715 compensado depois, com sobra da T259, adiantamento novo e pagamento em dinheiro.

## Editar a notinha depois de uma compensação: "alterado em outra sessão" (23/11/2026, v264)

Caso T787. A cliente abriu a edição, clicou "Usar adiantamento nesta compra" (R$ 25.000,04), digitou nas observações "descontado adiantamento de 15.000,04 / 10.000,00" e clicou em Salvar. Apareceu "O pedido foi alterado em outra sessão. Reabra o histórico antes de editar." A tela ainda mostrava "Saldo a pagar R$ 45.993,05", mesmo com a compensação listada.

Causa: depois da compensação, a edição reabre e lê a notinha da nuvem. Essa leitura pode vir da cópia local do Firebase, que ainda não recebeu a gravação do servidor. Quem dá a resposta da API é o servidor, e a atualização da nuvem chega ao navegador um pouco depois. A edição ficou com a versão de antes da compensação. Ao salvar, a conferência ("a notinha na nuvem é a mesma que abri?") falhou e a gravação foi recusada. A recusa era correta, porque gravar a cópia velha desfaria a compensação, mas a mensagem não dizia o que fazer.

Correção (purchase-order.js):
- **Abrir a edição** (`phase4PurchaseEditTicket`): se a leitura da nuvem não bate com a notinha local em total, saldo ou situação, tenta de novo até 4 vezes (350 ms entre uma e outra) antes de montar a tela.
- **Salvar sem mudar valores** (observações, itens com o mesmo total, datas, ordem de compra), quando a notinha mudou na nuvem: `purchaseMergeEdit` grava por cima da versão atual só os campos que a edição mudou. Os campos de dinheiro (`PURCHASE_MONEY_FIELDS`: total, saldo, situação, adiantamento, parcelas, recibo, fornecedor…) ficam como estão na nuvem. Se a edição mexeu num campo de dinheiro, ou num campo que a outra tela também mudou, a gravação é recusada como antes. O aviso diz "Ele tinha um pagamento ou compensação registrado depois que você abriu: o saldo atual foi mantido."
- **Recusa por mudança** (`PURCHASE_CHANGED`, `TICKET_CHANGED`, `PAYABLE_CHANGED`, `ADVANCE_CHANGED`, `CREDIT_CHANGED`): a edição reabre sozinha com os valores atuais e mantém o que a pessoa digitou (itens, desconto, frete, observações, ordem e data). A mensagem explica que basta conferir e salvar de novo.

Testes: `test/purchase-edit-merge.test.js`. Teste de tela, 6/6:
- o caso da cliente;
- outra tela compensa com a edição aberta e a observação é gravada;
- mudança de preço com compensação no meio: reabre mantendo o preço e grava na segunda tentativa.

## Notinha mostra a sobra das compras anteriores como "saldo devedor anterior" (23/11/2026, v263)

Caso Ismael. Na primeira notinha (R$ 17.380,06), a cliente abateu o saldo devedor de R$ 15.377,15 e os adiantamentos de R$ 7.775,07 e R$ 5.000,00. Ela escreveu nas observações "ficando saldo devedor de 10.772,16". Na notinha seguinte (R$ 15.754,90), a impressão mostrava os dois adiantamentos separados: R$ 7.775,07 com R$ 5.772,16 aplicados, R$ 5.000,00 aplicados, mais as linhas "Valor total dos adiantamentos usados R$ 12.775,07" e "Já usado em compras anteriores R$ 2.002,91". Ela esperava só "saldo devedor R$ 10.772,16". Para ela, o que sobra depois de uma notinha vira saldo devedor do fornecedor, e na notinha seguinte é isso que se desconta.

Regra da impressão (`printHtml` / `printCarriedCutoff` em purchase-order.js). Um adiantamento aplicado no fechamento é **sobra de compra anterior** quando:
- já tinha sido usado em parte antes (`valorOriginal − valorAplicado − valorPendente > 0`); ou
- a forma é crédito/saldo; ou
- a data dele é até o último dia em que uma notinha anterior do mesmo fornecedor usou adiantamento, no fechamento ou depois, pelo Contas a Pagar. Só contam usos até a data desta notinha. "Notinha anterior" quer dizer data menor, ou mesma data com número menor.

A sobra aparece numa linha só, **"Saldo devedor anterior descontado"**, no resumo e na tabela ("Saldo devedor anterior · Sobra das compras anteriores"). Os adiantamentos novos (dados depois da notinha anterior) continuam com o valor total, como pedido na v253, agora com o nome "adiantamento novo" quando os dois aparecem juntos. Saiu a linha "Já usado em compras anteriores", que só existia para fechar a conta dos adiantamentos repartidos.

Testes: `test/purchase-order-print.test.js` cobre o caso Ismael, o caso T715 (saldo anterior mais adiantamento novo) e a sobra de adiantamento usado em parte antes.

## Usar o adiantamento da compra mais antiga para a mais nova (23/11/2026, v262)

Caso Sergio Spader. Havia duas notinhas, T259 (17/11, R$ 29.963,40) e T715 (19/11, R$ 103.573,25), e dois adiantamentos, de 17/11 (R$ 99.990,80) e de 19/11 (R$ 32.000,00). A cliente usou "Usar adiantamento nesta compra" na T715. O sistema pôs os R$ 99.990,80 inteiros e mais R$ 3.582,45 do de 19/11 na T715, e a T259, mais antiga, ficou em aberto. O saldo final estava certo (R$ 1.545,85), mas na compra errada. A cliente pensa como na Ficha: o adiantamento de 17/11 paga a T259, sobram R$ 70.027,40, e esses mais os R$ 32.000,00 vão para a T715, que fica com R$ 1.545,85. Ela desfez a compensação e não achou como fazer nessa ordem. A tela mostrava "Adiantamento livre R$ 131.990,80", e ela esperava R$ 102.027,40, porque a T259 ainda estava em aberto.

Correção:
- **Servidor** (`applyAdvances` em payables): entre os adiantamentos que valem para a conta, usa primeiro o ligado ao pedido e depois o **mais antigo pela data**. Antes usava a ordem da lista.
- **Plano da compra mais antiga para a mais nova** (`erpSupplierAdvancePlan` / `erpSupplierCompensateOldestFirst` em purchase-order.js):
  - pega as contas em aberto do fornecedor: notinhas e saldo inicial (`compra_antiga`);
  - ordena pela data da compra e, dentro do pedido, pelo vencimento da parcela;
  - simula o uso do adiantamento como o servidor faz;
  - mostra numa confirmação o que cada pedido abate e com quanto fica;
  - compensa conta por conta pelo mesmo caminho de Contas a Pagar.
- **Edição da notinha:** se o fornecedor tem compra em aberto mais antiga, o quadro amarelo diz qual é e o resultado ("este pedido abate R$ 102.027,40 e fica com R$ 1.545,85 a pagar"). Ele oferece "Usar da mais antiga para a mais nova" ou "Usar só nesta compra". A oferta depois de salvar uma edição também segue a mais antiga primeiro.
- **Ficha do fornecedor:** botão **Compensar adiantamentos (R$ …)**, que aparece quando há adiantamento livre e compra em aberto.
- **Ficha mais clara:** a parte de um adiantamento usada numa compra aparece como "Parte do adiantamento X de 17/11/2026, usada no Ticket T259", com a data do adiantamento, logo antes do resto dele. O adiantamento original mostra a divisão: "Valor total R$ 99.990,80: R$ 29.963,40 no Ticket T259, R$ 70.027,40 no Ticket T715". O saldo acumulado lê como a cliente pensa: 29.963,40, depois 0,00, "te deve 70.027,40", 33.545,85 e por fim 1.545,85.

Testes:
- `test/supplier-advance-oldest-first.test.js`;
- `test/payables-advance-reconciliation.test.js` (mais antigo primeiro no servidor);
- teste de tela com o caso do Sergio, pela Ficha e pela edição da T715, com F5 (8/8 cada).

## Painel, Ficha e extrato do fornecedor contam só notinhas (23/11/2026, v260)

Depois da v259 procurei o mesmo defeito em outras telas: somar **todo** ticket de `TICKETS_DB` como se fosse compra. A mesma lista guarda notinhas, pesagens da balança (em andamento, "Aguard. Preço", "Consolidado") e pesagens de venda. Estes lugares somavam tudo:
- **Painel:** "Compras do mês" (valor e número de tickets) e o gráfico de 6 meses. Uma pesagem juntada numa notinha contava como mais um ticket. A pesagem guarda os quilos, não o valor, por isso o valor quase não mudava, mas a contagem sim.
- **Extrato do fornecedor, canhoto e "fornecedores sem entrega há 30 dias"** (`_indiceTicketsPorForn`): mostravam a pesagem "Consolidado" ao lado da notinha dela.
- **Ficha do fornecedor:** a pesagem "Consolidado" aparecia como compra, e a pesagem de venda também, quando tinha o código do fornecedor.
- **Resumo do fornecedor no lançamento antigo** (últimas compras): mesma coisa. Ele também quebrava quando havia um ticket sem data.

A regra agora é uma só (`_ticketEhCompra` / `_ticketsDeCompra` no app-core). Conta como compra o ticket que:
- não é pesagem de venda;
- não é pesagem em andamento (`_balSessao`, `_rodEntrada`, `_rodSessao`);
- não está "Aguard. Preço", "Aguard. Saída" nem "Consolidado";
- não foi juntado numa notinha que ainda existe.

O estoque usa a mesma lista de pesagens juntadas (`_pesagensConsolidadas`) e continua contando a pesagem que aguarda preço, porque o material já está no pátio.

Também na v260:
- **"Cheques pendentes" do Painel:** somava só os cheques da aba antiga de cheques de fornecedor. Agora soma os cheques "A compensar" de **Cheques a compensar** (`chequesControle`), sem os excluídos. É o mesmo número que a tela mostra. O Painel se redesenha quando a lista de cheques chega.
- **Excluir notinha antiga:** além das pesagens que apontam para a notinha (`_consolidadoEm`), também volta para "Aguard. Preço" a pesagem "Consolidado" que está só na lista `_ticketsOrigemIds` da notinha. Isso não vale para pesagem que aponta para outra notinha.

Testes: `test/stock-weighing-double-count.test.js` (4), `test/dashboard-supplier-credit-regression.test.js` (Painel com cheques) e `test/erp-load-performance.test.js` (extrato sem pesagens). Teste de tela: Painel, Ficha, extrato e estoque com notinha, pesagem juntada, pesagem aguardando preço e pesagem de venda (6/6).

## Estoque: pesagem que virou notinha contava em dobro (23/11/2026, v259)

A cliente perguntou se excluir uma notinha tira o material do estoque, porque o estoque deu "uma diferença muito grande". O estoque não é gravado: é calculado na hora. As entradas vêm dos tickets em `TICKETS_DB` (`getEntradasMaterial`) e as saídas, das vendas e das entregas da Ficha do Cliente. Excluir uma notinha tira os quilos dela, mas a soma de entradas pegava **todo** ticket. Isso causava:
- **Contagem em dobro:** a pesagem da balança que virava notinha continuava contando ("Consolidado"), e a notinha também. Exemplo: 1.000 kg pesados apareciam como 2.000 kg.
- **Pesagem de venda (`tipo: 'venda'`) como entrada:** ela somava no estoque, enquanto a venda já tirava o material.
- **Exclusão da notinha:** a pesagem de origem ficava "Consolidado", apontando para uma notinha que não existe mais. Continuava contando e não podia ser lançada de novo.

Correção:
- **Cálculo** (`_ticketsNoEstoque`): não conta pesagem de venda. Não conta pesagem já transformada em notinha que ainda existe (pelo `_consolidadoEm` da pesagem ou pelo `_ticketsOrigemIds` da notinha). Uma pesagem cuja notinha foi excluída volta a contar, porque o material continua no pátio.
- **Exclusão da notinha** (`deletePurchaseOrder`): as pesagens consolidadas nela voltam para "Aguard. Preço" (`_balFinalizado: true`, sem `_consolidadoEm`, `_liberadoDe` com o número da notinha). A tela avisa: "A pesagem … voltou para Aguardando preço: o material continua no estoque até você lançar a notinha de novo ou excluir a pesagem."
- **Pesagens de notinhas excluídas antes da v259:** continuam "Consolidado" (não voltam sozinhas), mas contam no estoque como antes.

Depois de atualizar, o estoque cai nos materiais que chegaram pela balança (some a contagem dupla) e nos que tiveram pesagem de venda. Se alguém ajustou "Estoque inicial" ou "Saídas" à mão para compensar a diferença, esses ajustes precisam ser revistos.

## Excluir "dinheiro recebido para repasse" e desfazer PIX de repasse (22/11/2026, v258)

O botão "Dinheiro recebido / Valor a repassar" da Ficha do fornecedor serve para quando o fornecedor entrega dinheiro em espécie e a empresa devolve por PIX. A cliente o usou por engano para registrar que o fornecedor pagou parte de uma dívida (caso Helmerson Peixer: R$ 1.955,70 e R$ 2.775,75). O módulo só registrava; não excluía nem desfazia.

Agora `POST /api/finance/supplier-cash-repasses` tem mais duas ações:
- **`delete`:** exclui um recebimento que ainda não teve PIX. Apaga `fornecedorRepasses/<forn>/<id>` e a entrada em espécie `fornecedorRepassesCaixa/<id>`, que é a que aparece no fluxo de caixa. O banco não é mexido, porque o recebimento nunca lançou nada no banco. Se o recebimento já teve PIX, recusa com `RECEIPT_HAS_REPASSES`.
- **`undo-pay`:** desfaz um PIX registrado por engano. Apaga a saída `LB-REP-…` do extrato e marca `lancBancoDeletedV2`; o valor volta a ficar a repassar.
- **Nas duas:** confere `expectedVersion`, registra a operação e exige `canPayables` ou `canFinance`, como as outras ações.

Na janela, cada recebimento sem PIX ganhou **Excluir recebimento**, e cada PIX ganhou **Desfazer PIX**. A tela tira a saída do extrato local na hora (`window.erpBankMovementRemoved`).

Também na v258:
- **Aba "Custo Casa":** saiu do menu, da lista de permissões de usuário e do quadro do painel, a pedido da cliente. "Contas da Dona" continua. Os dados (`custosCasa`) ficam guardados. Quem tinha "Custo Casa" como primeira aba entra na primeira aba que existe.
- **Tabelas de preço (fornecedor e cliente):** texto do WhatsApp, imagem, impressão e a lista da tela de cliente saem em ordem alfabética (`_precosOrdenados`, ignorando acento, números em ordem natural). Antes saíam na ordem em que os preços foram gravados.

## Excluir adiantamento ou notinha que já quitou conta (19/11/2026, v257)

Caso da cliente (Ismael, T449): um adiantamento de R$ 25.000 quitou R$ 9.915,45 da conta da T449 em Contas a Pagar. Na Ficha isso aparece em duas linhas: a sobra de R$ 15.084,55 (Pendente) e a parte usada (Pago, "Compensação parcial – CP"). Ao tentar excluir a sobra, o sistema recusava (`ADVANCE_ALREADY_COMPENSATED`) e mandava usar o 🕒 da conta. A conta, porém, está quitada e não aparece no filtro "Em aberto" de Contas a Pagar. Excluir a notinha também recusava, com "Estorne o pagamento antes de excluir", sem dizer onde.

Agora:
- **Excluir adiantamento** (lista, Ficha do fornecedor, `excluirAdiantamento`): quando o servidor recusa por compensação, a tela procura os pagamentos que usaram o adiantamento (`adtUsos[].cod` ou `adtUsos[].parcial`, por `window.erpPaymentsOfAdvance`). Ela mostra a conta e o valor e oferece desfazer: o valor volta ao adiantamento, a conta volta a ficar em aberto e o banco não é mexido.
  - **Se a linha era a parte usada** (`origem: compensacao_cp`), termina aí: a linha some e o adiantamento de origem volta inteiro.
  - **Se era o adiantamento:** depois de desfazer, a tela pergunta de novo se quer excluir; a exclusão leva a saída do banco junto.
- **Excluir notinha** (`excluirEntradaCompra`): com `PURCHASE_HAS_FINANCE`, `PURCHASE_HAS_PAYMENTS` ou `PURCHASE_HAS_LINKS` e pagamentos na conta, a tela lista os pagamentos e oferece "Desfazer e excluir a compra". A segunda tentativa não pergunta de novo.
- **Ordem do desfazer:** `window.erpUndoPayments` desfaz do último pagamento para o primeiro de cada conta, porque o índice muda ao excluir. Cada desfazer é o mesmo estorno do 🕒 (`reversePayablePayment`).
- **Contas a Pagar:** com texto na busca e filtro de situação diferente de "Todas", aparece "Há mais N conta(s) com “…” fora do filtro “Em aberto” (contas quitadas, onde fica o 🕒…)" com o botão **Mostrar todas** (`hiddenByStatus`).
- **Pagamento antigo sem `adtUsos`:** a mensagem explica como achar a conta (filtro "Todas" em Contas a Pagar).

## Baixar o total de uma notinha já paga ou compensada (19/11/2026, v256)

Caso da cliente (T449): a notinha foi salva sem adiantamento e quitada depois com "Usar adiantamento nesta compra" (ou "Compensar adiantamento" em Contas a Pagar). Ao corrigir os itens, o total ficou R$ 292,60 abaixo do que já estava compensado, e a edição travava em "Requer conciliação". O único jeito de sair era Contas a Pagar → 🕒 → Excluir. Mas Contas a Pagar abre no filtro "Em aberto" e a conta quitada não aparece; é preciso escolher "Quitadas" ou "Todas".

Agora, na edição das compras confirmadas pelo servidor (`_purchaseOperationId`):
- **Quadro Pagamento:** lista "Pagamentos e compensações feitos depois do fechamento" (os `pagamentos` das contas do pedido), cada um com o botão **Desfazer**. Ele usa o mesmo estorno de Contas a Pagar (`window.erpPayablesReverse`):
  - compensação: o valor volta ao adiantamento e o banco não é mexido;
  - pagamento em dinheiro: a saída sai do extrato.
- **Itens já editados:** continuam na tela depois do Desfazer (`phase4PurchaseUndoPayment` reabre o pedido e devolve itens, desconto, frete, observações e datas).
- **Ao salvar a edição depois de desfazer uma compensação:** o sistema pergunta "Usar de novo o adiantamento?" (`offerAdvanceAgain`, mesmo caminho da v250).
- **Mensagens:**
  - o saldo mostra "Pago a mais: R$ …" no lugar de "Requer conciliação";
  - o erro ao salvar diz para clicar em "Desfazer";
  - nas compras antigas, o erro aponta para o 🕒 de Contas a Pagar no filtro "Quitadas".

As regras de dinheiro não mudaram: são três operações que já existiam (estorno, edição e compensação), cada uma conferida pelo servidor. Teste de tela: desfazer, salvar e usar de novo, com a compra quitada no fim, a sobra no adiantamento e o banco intacto.

## Usar adiantamento lançado depois da notinha (18/11/2026, v250)

Caso da cliente (T353): a notinha de R$ 70.622,40 foi fechada usando R$ 52.506,24 de adiantamento (sobraram R$ 18.116,16). Depois chegou um adiantamento novo de R$ 150.093,96, e a notinha não oferecia usá-lo.

- **Regra:** a regra de Contas a Pagar não muda: "Pagar → Compensar adiantamento" (`payPayable` com `advanceAmount`, sem banco). Ela usa os adiantamentos Pendentes do fornecedor que não estão presos a outra compra, divide o que sobra (`compensacao_cp`) e pode ser desfeita pelo 🕒 (o adiantamento volta inteiro).
- **Na notinha:** Compra Sucata → Histórico → Editar mostra no quadro Pagamento "Adiantamento livre deste fornecedor: R$ … — Usar adiantamento nesta compra". O botão confirma quanto vai usar e quanto sobra, compensa as parcelas em aberto da mais antiga para a mais nova e reabre o pedido atualizado. Ponte: `window.erpPayablesCompensateAdvance` (`web/erp/payables.tsx`).
- **Na impressão:** "Adiantamentos / abatimentos no fechamento" continua com o do fechamento (R$ 52.506,24). O novo aparece em "Pagamentos e abatimentos posteriores" (R$ 18.116,16) e na tabela "Pagamentos registrados após o pedido" (Compensação de adiantamento). O que sobra (R$ 131.977,80) aparece como saldo devedor do fornecedor.
- **Limite:** o botão só aparece em compras confirmadas pelo servidor (`_purchaseOperationId`). Em compras muito antigas, uma rotina antiga do `phase3` recalcula compra e conta na tela, então elas seguem pelo caminho de Contas a Pagar.

## Tirar adiantamento de uma compra (18/11/2026, v248)

Pedido da cliente: apagar um adiantamento que já estava abatido numa notinha (ex.: R$ 3.424,95 na T269), sem quebrar a compra.

A ação nova `POST /api/finance/purchase-advance-detach` (`server/modules/purchases/application/detach-purchase-advance.ts`) tira **um** adiantamento de **uma** compra, numa gravação só:
- **Adiantamento:** volta a ficar Pendente com o valor que estava abatido naquela compra (`refundAdvanceReceipt` com o código do adiantamento). O histórico fica em `devolucoesCompra`.
- **Compra:** o abatimento (`adiantamento`) cai, o saldo a pagar sobe no mesmo valor e o recibo registra a devolução (`reciboFinanceiro.devolucoes`). O total dos itens não muda.
- **Contas a Pagar:** com parcela única, a conta da compra sobe; parcelado, a última parcela em aberto sobe; compra já quitada ganha uma conta nova com a diferença (`CP-AJUSTE-…`, a mesma regra da correção de compra paga).
- **Proteções:**
  - mesmas travas da edição de compra e dos adiantamentos;
  - recusa se a compra mudou em outra tela;
  - repetir a mesma operação não devolve duas vezes;
  - compra paga com cheque ou crédito antigo continua pedindo conciliação;
  - é preciso acesso a Compras e a Adiantamentos (ou Financeiro).

Onde a cliente usa:
- **Adiantamentos → 🗑:** se o adiantamento está abatido em compra, a tela mostra o(s) pedido(s) e o valor e oferece tirar da compra. Depois disso, a exclusão normal continua (com a confirmação de sempre).
- **Compra Sucata → Histórico → Editar pedido:** o quadro Pagamento lista os adiantamentos abatidos, cada um com o botão "Tirar desta compra". A tela reabre o pedido já atualizado.
- Adiantamento usado para pagar uma conta em Contas a Pagar (não uma compra) continua pelo 🕒 Excluir pagamento.

## Controle de cheques só pelo servidor (18/11/2026, v247)

Desde a v247 o navegador também não grava `chequesControle` nem `chequesControle_del` (regras com `.write: false`). A aba "Cheques a compensar" continua igual, mas cada ação vai à API `banking/ledger`:

| Ação | Botão |
|---|---|
| `save-cheque` | + Novo Cheque e Editar (formulário) |
| `batch-cheques` | 📦 Remessa (vários): números em sequência, pula os que já existem no banco |
| `toggle-cheque-discount` | 🛒 desconta da compra |
| `import-legacy-cheques` | 🔄 Sincronizar aba antiga (enviado em lotes de 200) |
| `clear-cheques`, `reopen-cheque`, `delete-cheque` | Compensar, depositar em lote, Reabrir, Excluir (v244) |

Problemas corrigidos junto:
- **Editar cheque que já saiu do banco:** o formulário deixava trocar valor, banco, número, situação ou data de compensação sem mexer no extrato. A saída ficava sobrando ou com valor diferente. Agora o servidor recusa e pede Reabrir antes (o valor volta ao banco). Destino, data de saída e vencimento continuam editáveis.
- **Cheque de adiantamento:** não se edita nem se marca/desmarca "desconta da compra" pelo controle; corrige-se pelo próprio adiantamento.
- **Número repetido no mesmo banco:** o servidor recusa, com a mesma regra dos adiantamentos (`chequeIdentity`). "Cheque de Terceiro" pode repetir.
- **🔄 Sincronizar aba antiga:**
  - antes, ela marcava como "NÃO EXISTE" cheques que não estavam na aba antiga, inclusive os criados pelos adiantamentos, e regravava o cheque apagando o vínculo com o adiantamento;
  - agora o servidor preserva os cheques de adiantamento e, nos que já saíram do banco, muda só o nome e a data;
  - ao marcar "não existe", mantém os outros dados do cheque.
- **Saíram** os botões de correção de uma vez só ("➕ Completar Gratus Sicredi", "🔧 Corrigir Acredi" e a correção definitiva do Gratus Sicredi). Eles aplicavam conferências de agosto e dezembro de 2025, e rodar de novo hoje podia desfazer compensações e cancelamentos feitos depois. A configuração `legacyRepairs` no Firebase deixou de ser usada para isso.
- **Saiu** a rotina de "reparo" que rodava ao abrir a aba (`_chqRepararBase`), que estava vazia.

## Tela de Bancos em React (17/11/2026, v245)

A aba Contas Bancárias é React (`web/modules/banking/`) e grava pela mesma API `banking/ledger`. Nada muda para a cliente, exceto:
- **Menu "Mais":** acompanha o botão quando a tabela ou a página rolam, em vez de fechar, e continua aberto quando outro computador grava. Antes, a rolagem que o próprio clique provoca (botão perto da borda, tela estreita) podia fechar o menu na hora.
- **Busca:** agora procura também no código, tipo, CPF/CNPJ, observação e empresa, sem diferenciar acentos.
- **Excluir conta:** a tela confere os lançamentos antes de perguntar. O servidor confere de novo, também os adiantamentos pendentes.
- **Novo lançamento:** já vem com a data de hoje.

## Sincronização: fornecedor (ou outro registro) sumindo

- **O que acontecia:** quando o mesmo registro estava gravado em duas chaves no Firebase (uma antiga sem `id` e outra nova), a limpeza de duplicados marcava o `id` como excluído. Como os dois têm o mesmo `id`, **os dois sumiam** da tela, e a marca de exclusão podia ir para as outras telas.
- **Agora:** a cópia é retirada da lista sem marcar o `id` que continua em uso.
- Vale para todas as listas sincronizadas (fornecedores, vendas, contas a receber, lançamentos etc.).
- Teste: `test/cash-flow.test.js`.

## Inicialização

- Ao restaurar a sessão depois do F5, a falta da lista de telas do usuário quebrava a abertura (`cu.tabs[0]`).
- Agora abre o Início.

## Conciliação

- **OFX:**
  - linha com valor zero (ex.: "SALDO DO DIA") é ignorada; antes, ela cancelava a importação inteira;
  - aceita valores com mais casas decimais (`-38.900000`), separador de milhar (`1.234,56` ou `1,234.56`), sinal `+` e valor como `-.5`.
- **"Registrar movimento no ERP"** atualiza o saldo de Bancos na hora e avisa as outras telas. "Criar título financeiro" também avisa.
- **Lista de movimentações:**
  - mostra 100 por vez, com "Mostrar mais";
  - a busca e os filtros procuram em todas as movimentações.
- **O que a conciliação faz** (API `/api/banking/reconcile`, só para quem tem `canBanking`):
  - importa OFX sem duplicar (FITID/conteúdo e conta de origem); o extrato importado não mexe no saldo;
  - sugere títulos por valor, data, tipo e descrição;
  - liga vários títulos a um movimento e vários movimentos a um título, com alocação parcial sem passar do valor;
  - ajustes (tarifa, desconto) exigem categoria e são só metadados: não viram lançamento contábil;
  - concilia em lote até 30 correspondências exatas, tudo ou nada;
  - arquiva, classifica e desfaz, com histórico de quem e quando;
  - o mesmo título não pode ser conciliado duas vezes, nem em contas diferentes;
  - "Registrar movimento no ERP" e "Criar título financeiro" usam identificador determinístico (repetir não duplica); o título nasce Pendente;
  - "Lançar despesa" (v340) cria a conta a pagar já paga pela conta do banco, na data do extrato, e concilia, tudo num clique e sem duplicar;
  - depois de conciliar, classificar ou arquivar, a próxima movimentação pendente abre sozinha (v340);
  - importar OFX recusa arquivo de outro banco ou de outra conta cadastrada; "Importações" exclui um arquivo importado na conta errada; lançamento ou título de outra conta não é sugerido nem aceito (v341).
- **Regra mantida:** conciliar **não** dá baixa em conta a pagar ou a receber, nem muda caixa ou saldo dos títulos. Só "Registrar movimento no ERP" e "Lançar despesa" mexem no saldo do banco; use os dois apenas quando o pagamento ainda não existir no ERP.
- **Limite:** até 10.000 eventos por conta; acima disso, é preciso arquivar.
- **Teste rápido:** importar `docs/examples/conciliacao-exemplo.ofx` duas vezes (a segunda não insere nada); ligar títulos de R$ 1.500 e R$ 1.000 a um débito de R$ 2.500 (diferença zero); tentar usar o mesmo título em outra conta (deve falhar).

## Pontos para combinar com a cliente

1. **Adiantamento de cliente:**
   - ao lançar, o ERP guarda o banco de entrada, mas não lança a entrada no extrato;
   - a entrada só aparece no banco quando o adiantamento é usado numa venda "Pago", na data da venda;
   - o mais correto seria lançar no dia em que o dinheiro entrou;
   - mudar isso exige tratar os adiantamentos antigos, para não contar em dobro. É o mesmo caso do cheque de cliente em `docs/REGRAS-CHEQUES-E-VENDAS.md`.
2. **Venda em permuta:** entra em "Vendas de Metais" no fluxo como dinheiro recebido, tanto a parcela "Permuta" quanto o crédito em permuta do Adiantamento de Cliente (v299). Na compra, a permuta já fica fora do fluxo (v295). Se o fluxo for só de dinheiro, a permuta da venda também deveria ficar fora.
3. **Lançamentos manuais no banco não entram no fluxo:**
   - por exemplo, tarifas e lançamentos criados pela conciliação;
   - o fluxo é montado com contas a pagar, contas a receber, adiantamentos e repasses;
   - para incluir esses lançamentos sem contar em dobro, eles precisam ser marcados como "manuais" ao serem criados.

## Testes

- Testes automáticos:
  - `test/cash-flow.test.js`: fluxo e limpeza de duplicados;
  - `test/payable-payment-reversal.test.js`: exclusão de pagamento pelo servidor, com o SDK real do Firebase sobre o banco simulado;
  - `test/bank-refresh.test.js`: lançamento automático protegido;
  - `test/bank-reconciliation.test.js`: OFX;
  - `test/reconciliation-advanced.test.js`: aviso às outras telas.
- Teste de tela de Contas a Pagar: 15 verificações, com compra criada pelo servidor, pagamento parcial, exclusão no 🕒, **F5** e adiantamento pela Ficha.
- Teste de tela de Bancos: 38 verificações com as funções reais do servidor (conciliação, pagamento e exclusão), sobre o banco simulado, terminando com **F5**:
  - saldos;
  - extrato paginado;
  - lançar, editar e excluir;
  - bancos com o mesmo nome;
  - receber;
  - pagar parcial;
  - excluir pagamento;
  - fluxo;
  - importar OFX, conciliar, desfazer e registrar tarifa;
  - lista grande;
  - integrações.

## Como testar em HML

1. Bancos → Extrato de uma conta com muitos lançamentos:
   - aparecem 25 por vez, o mais recente primeiro;
   - a busca encontra um lançamento antigo.
2. Pague uma conta a pagar em parte. O saldo do banco muda na hora, sem F5.
3. Fluxo de caixa: o valor pago aparece no mês do pagamento.
4. Na conta paga, abra 🕒 e exclua o pagamento:
   - a conta volta a ficar devida com o valor certo;
   - a saída some do extrato, inclusive depois de F5.
5. Se houver dois bancos com o mesmo nome, receba uma conta escolhendo o segundo. A entrada cai nele.
6. Conciliação: importe um OFX que tenha linha de saldo zerada. A importação passa e ignora essa linha.

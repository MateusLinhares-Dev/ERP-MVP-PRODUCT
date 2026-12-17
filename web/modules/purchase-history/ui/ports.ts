export interface PurchaseHistoryPort {
  edit(key: string): void;
  remove(key: string): void;
  pay(ticket: string): void;
  unmarkPaid(key: string): void;
  print(key: string): void;
}

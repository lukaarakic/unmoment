import type { Moment } from 'moment';

export interface Order {
  createdAt: Date;
  paidAt?: Date;
  updated: number | Date;
  dueMs: number;
  label: string;
  window: { start: Moment; end: Moment | null };
}

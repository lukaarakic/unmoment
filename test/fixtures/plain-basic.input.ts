import moment from 'moment';

export function tomorrow() {
  return moment().add(1, 'day').format('YYYY-MM-DD');
}

export const nowMs = moment().valueOf();
export const unixSeconds = moment().unix();
export const iso = moment().toISOString();
export const asDate = moment().clone().subtract(2, 'h').toDate();
export const startOfToday = moment().startOf('day').toDate();
export const nextQuarter = moment().add(1, 'Q').format('YYYY-MM-DD');

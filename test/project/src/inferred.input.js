import moment from 'moment';

const orders = [{ at: new Date(0) }];

export const days = orders.map((order) => moment(order.at).format('YYYY-MM-DD'));

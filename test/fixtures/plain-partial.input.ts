import moment from 'moment';

const today = moment().format('YYYY-MM-DD');
const parsed = moment('2024-01-01', 'YYYY-MM-DD');
const label = moment().format('dddd, MMMM Do');
const later = moment().add(3, 'days');

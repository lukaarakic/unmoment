import * as moment from 'moment';

const value = <any>window;
export const stamp = moment(value.when as Date).unix();

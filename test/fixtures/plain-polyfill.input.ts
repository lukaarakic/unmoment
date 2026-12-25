import moment from 'moment';
import { readFile } from 'node:fs/promises';

export const stamp = moment().format('YYYY-MM-DDTHH:mm:ss');

import moment from 'unmoment-runtime/compat';
import 'unmoment-runtime/locale/de';
import { formatDate, toZoned } from 'unmoment-runtime';

moment.locale('de');

export const day = (date) => formatDate(toZoned(date), 'LL');

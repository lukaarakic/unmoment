import moment from 'unmoment-runtime/compat';
import 'unmoment-runtime/locale/de';
import { formatDate } from 'unmoment-runtime';

moment.locale('de');

export const day = (date) => formatDate(date, 'LL');

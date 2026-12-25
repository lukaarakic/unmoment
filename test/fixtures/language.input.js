import moment from 'moment';
import 'moment/locale/de';

moment.locale('de');

export const day = (date) => moment(date).format('LL');

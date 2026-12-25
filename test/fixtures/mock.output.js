// TODO(unmoment): converted code does not use this mock. Fake the time in another way, such as with fake timers.
jest.mock('unmoment-runtime/compat', () => () => jest.requireActual('unmoment-runtime/compat')('2020-04-01T00:00:00.000Z'));

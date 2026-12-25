const value = <any>window;
// CHECK(unmoment): this throws if value.when as Date is not a valid Date, where Moment did not.
export const stamp = Math.floor((value.when as Date).getTime() / 1000);

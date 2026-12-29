import { describe, expect, it } from "vitest";
import { addWorkingDays, isWorkingDay, workingDaysBetween } from "@/lib/dates";

describe("isWorkingDay", () => {
  it("treats Monday to Friday as working days", () => {
    expect(isWorkingDay("2027-01-11")).toBe(true); // Monday (TODAY)
    expect(isWorkingDay("2027-01-08")).toBe(true); // Friday
  });

  it("treats Saturday and Sunday as not working days", () => {
    expect(isWorkingDay("2027-01-09")).toBe(false); // Saturday
    expect(isWorkingDay("2027-01-10")).toBe(false); // Sunday
  });
});

describe("addWorkingDays", () => {
  it("steps over the weekend", () => {
    expect(addWorkingDays("2027-01-08", 1)).toBe("2027-01-11"); // Fri -> Mon
  });

  it("counts day 1 as the first working day after a Saturday", () => {
    // PT-1006 was received on a Saturday (2027-01-02).
    expect(addWorkingDays("2027-01-02", 1)).toBe("2027-01-04"); // Monday
    expect(addWorkingDays("2027-01-02", 10)).toBe("2027-01-15");
  });

  it("adds 10 working days from a Thursday", () => {
    // PT-1001 was received on Thursday 2026-12-24.
    expect(addWorkingDays("2026-12-24", 10)).toBe("2027-01-07");
  });

  it("leaves the date unchanged for 0", () => {
    expect(addWorkingDays("2027-01-11", 0)).toBe("2027-01-11");
  });

  it("finds the end of the at-risk window (TODAY + 2 working days)", () => {
    expect(addWorkingDays("2027-01-11", 2)).toBe("2027-01-13");
  });

  it("rejects dates that are not YYYY-MM-DD", () => {
    expect(() => addWorkingDays("11/01/2027", 1)).toThrow(/YYYY-MM-DD/);
  });
});

describe("workingDaysBetween", () => {
  it("is 0 for the same day", () => {
    expect(workingDaysBetween("2027-01-11", "2027-01-11")).toBe(0);
  });

  it("counts working days ahead", () => {
    expect(workingDaysBetween("2027-01-11", "2027-01-12")).toBe(1);
    expect(workingDaysBetween("2027-01-11", "2027-01-13")).toBe(2);
    expect(workingDaysBetween("2027-01-11", "2027-01-14")).toBe(3);
    expect(workingDaysBetween("2027-01-11", "2027-01-15")).toBe(4);
  });

  it("is negative for dates in the past", () => {
    expect(workingDaysBetween("2027-01-11", "2027-01-08")).toBe(-1); // Fri before
  });
});

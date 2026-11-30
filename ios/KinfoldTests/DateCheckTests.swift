import XCTest
@testable import Kinfold

/// Mirrors the web tests in test/logic.test.js for the date rule.
final class DateCheckTests: XCTestCase {
    func testMonthName() { XCTAssertTrue(DateCheck.appears(in: "Your visit is December 12, 2026.", iso: "2026-12-12")) }
    func testShortMonth() { XCTAssertTrue(DateCheck.appears(in: "Pick up by Dec. 3", iso: "2026-12-03")) }
    func testSpanish() { XCTAssertTrue(DateCheck.appears(in: "Cita el 12 de diciembre de 2026", iso: "2026-12-12")) }
    func testSlashes() { XCTAssertTrue(DateCheck.appears(in: "Due 12/12/2026", iso: "2026-12-12")) }
    func testWrongYear() { XCTAssertFalse(DateCheck.appears(in: "December 12, 2025", iso: "2026-12-12")) }
    func testInvented() { XCTAssertFalse(DateCheck.appears(in: "Call the office soon.", iso: "2026-12-12")) }
    func testNotADay() { XCTAssertFalse(DateCheck.appears(in: "December 123", iso: "2026-12-12")) }
    func testInvalidISO() { XCTAssertFalse(DateCheck.appears(in: "2026-02-30", iso: "2026-02-30")) }

    func testVerifyRemovesInventedDate() {
        let r = Reading(kind: "appointment", summary: "", actions: [
            Action(title: "Attend visit", due: "2026-12-12", type: "appointment"),
            Action(title: "Pay bill", due: "2026-12-20", type: "payment"),
        ], questions: [])
        let out = DateCheck.verify(r, text: "Visit on December 12, 2026. Pay your bill.")
        XCTAssertEqual(out.actions[0].dateCheck, .verified)
        XCTAssertNil(out.actions[1].due)
        XCTAssertEqual(out.actions[1].dateCheck, .removed)
        XCTAssertEqual(out.datesRemoved, 1)
    }
}

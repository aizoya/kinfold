import Foundation

/// Kinfold core rule, ported from src/logic.js: the model proposes dates, code decides whether to trust them.
/// Pure Swift, no network, no AI. Unit-tested in KinfoldTests/DateCheckTests.swift.
enum DateCheck {
    static let monthsEN = ["january", "february", "march", "april", "may", "june", "july",
                           "august", "september", "october", "november", "december"]
    static let monthsShort = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sept?", "oct", "nov", "dec"]
    static let monthsES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio",
                           "agosto", "septiembre", "octubre", "noviembre", "diciembre"]

    /// "2026-12-12" -> (2026, 12, 12) if it is a real calendar date, else nil.
    static func parse(_ iso: String?) -> (y: Int, m: Int, d: Int)? {
        guard let iso, iso.range(of: #"^\d{4}-\d{2}-\d{2}$"#, options: .regularExpression) != nil else { return nil }
        let p = iso.split(separator: "-").compactMap { Int($0) }
        guard p.count == 3 else { return nil }
        var c = DateComponents(); c.year = p[0]; c.month = p[1]; c.day = p[2]
        let cal = Calendar(identifier: .gregorian)
        guard c.isValidDate(in: cal) else { return nil }
        return (p[0], p[1], p[2])
    }

    private static func matches(_ pattern: String, in text: String) -> [[String?]] {
        guard let re = try? NSRegularExpression(pattern: pattern) else { return [] }
        let ns = text as NSString
        return re.matches(in: text, range: NSRange(location: 0, length: ns.length)).map { m in
            (0..<m.numberOfRanges).map { i in
                let r = m.range(at: i)
                return r.location == NSNotFound ? nil : ns.substring(with: r)
            }
        }
    }

    /// Does this ISO date actually appear in the document text?
    /// Accepts "December 12", "Dec 12", "12 de diciembre", "12/12/2026", "12/12", "2026-12-12".
    static func appears(in text: String, iso: String?) -> Bool {
        guard let iso, let (y, m, day) = parse(iso) else { return false }
        let t = text.lowercased()
        if t.contains(iso) { return true }
        let years = matches(#"\b(20\d\d)\b"#, in: t).compactMap { $0[1].flatMap(Int.init) }
        func yearOK(_ written: String?) -> Bool {
            guard var w = written else { return years.isEmpty || years.contains(y) }
            if w.count == 2 { w = "20" + w }
            return Int(w) == y
        }
        let yr = #"(?:,?\s+(20\d\d))?"#
        let pats = [
            "\\b\(monthsEN[m - 1])\\s+\(day)(?!\\d)\(yr)",
            "\\b\(monthsShort[m - 1])\\.?\\s+\(day)(?!\\d)\(yr)",
            "(?<!\\d)\(day)\\s+de\\s+\(monthsES[m - 1])(?:\\s+de\\s+(20\\d\\d))?",
            "(?<!\\d)0?\(m)/0?\(day)(?:/(\\d{4}|\\d{2}))?(?!\\d)",
        ]
        return pats.contains { p in matches(p, in: t).contains { yearOK($0.count > 1 ? $0[1] : nil) } }
    }

    /// Unverified dates are removed and flagged, never shown as fact.
    static func verify(_ reading: Reading, text: String) -> Reading {
        var r = reading
        var removed = 0
        r.actions = reading.actions.map { a in
            var a = a
            if let due = a.due {
                if appears(in: text, iso: due) { a.dateCheck = .verified }
                else { a.due = nil; a.dateCheck = .removed; removed += 1 }
            }
            return a
        }
        r.datesRemoved = removed
        return r
    }
}

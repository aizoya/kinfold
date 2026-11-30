import Foundation

enum DateCheckResult: String, Codable { case verified, removed }

struct Action: Codable, Identifiable, Hashable {
    var id = UUID()
    var title: String
    var due: String?
    var type: String
    var dateCheck: DateCheckResult?

    enum CodingKeys: String, CodingKey { case title, due, type }
}

struct Reading: Codable {
    var kind: String
    var summary: String
    var actions: [Action]
    var questions: [String]
    var datesRemoved: Int = 0
    var source: Source = .device

    enum Source: String { case device, cloud }
    enum CodingKeys: String, CodingKey { case kind, summary, actions, questions }

    /// Pull the first JSON object out of model output (models sometimes wrap it in ``` fences).
    static func parse(_ text: String) -> Reading? {
        guard let a = text.firstIndex(of: "{"), let b = text.lastIndex(of: "}"), a < b,
              let data = String(text[a...b]).data(using: .utf8) else { return nil }
        return try? JSONDecoder().decode(Reading.self, from: data)
    }
}

/// Same instructions as the web app (src/logic.js readPrompt), plus the JSON shape spelled out,
/// because on-device structured output on iOS is not documented yet.
enum Prompts {
    static func read(_ documentText: String) -> String {
        """
        You read health paperwork for a family caregiver. Use only facts written in the document. \
        Return ONLY a JSON object: {"kind": one of portal_message|appointment|prescription|bill|insurance|test_result|other, \
        "summary": string, "actions": [{"title": string, "due": "YYYY-MM-DD" or null, \
        "type": one of appointment|refill|payment|call|form|other}], "questions": [string]}. \
        summary: 2 or 3 short plain sentences: what this is, and the main thing it asks the family to do. \
        Do not interpret test results beyond the words in the document. \
        actions: every task the family must do. Start each with a verb, under 10 words. \
        due: the date the document gives for that task, else null. \
        questions: 2 or 3 short questions to ask the care team. \
        Never diagnose, never reassure, never suggest changing a medicine, never invent dates, names or amounts.

        DOCUMENT:
        \(documentText)
        """
    }
}

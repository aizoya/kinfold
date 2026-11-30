import SwiftUI
import PhotosUI

/// English and Spanish strings live together so every screen ships in both languages.
struct L {
    let es: Bool
    var title: String { "Kinfold" }
    var tagline: String { es ? "Lee el papeleo de salud de tu familia, en privado." : "Read your family's health paperwork, privately." }
    var pick: String { es ? "Elegir foto del documento" : "Choose a photo of the paper" }
    var reading: String { es ? "Leyendo en este iPhone…" : "Reading on this iPhone…" }
    var onDevice: String { es ? "Leído en este iPhone. La foto no salió del teléfono." : "Read on this iPhone. The photo never left the phone." }
    var inCloud: String { es ? "Leído por Gemini en la nube (solo el texto, con tu permiso)." : "Read by Gemini in the cloud (text only, with your permission)." }
    var consentTitle: String { es ? "¿Leerlo en la nube?" : "Read it in the cloud?" }
    var consentBody: String {
        es ? "Este iPhone no tiene Apple Intelligence. El texto del documento (no la foto) irá a Gemini de Google para leerlo. Nada se guarda en Kinfold."
           : "This iPhone doesn't have Apple Intelligence. The document's text (not the photo) will go to Google's Gemini to be read. Kinfold stores nothing."
    }
    var consentYes: String { es ? "Leer en la nube" : "Read in the cloud" }
    var consentNo: String { es ? "Ahora no" : "Not now" }
    var todo: String { es ? "Qué hay que hacer" : "What to do" }
    var ask: String { es ? "Preguntas para el equipo médico" : "Questions for the care team" }
    var verified: String { es ? "Fecha comprobada en el documento" : "Date checked against the paper" }
    var removed: String { es ? "Fecha quitada: no aparece en el documento" : "Date removed: it isn't on the paper" }
    var failed: String { es ? "No se pudo leer. Prueba con una foto más clara." : "Couldn't read that. Try a clearer photo." }
}

struct ContentView: View {
    @StateObject private var reader = Reader()
    @State private var es = Locale.current.language.languageCode?.identifier == "es"
    @State private var item: PhotosPickerItem?
    @State private var text = ""
    @State private var reading: Reading?
    @State private var busy = false
    @State private var askConsent = false
    @State private var error: String?

    private var l: L { L(es: es) }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    Text(l.tagline).font(.title3.weight(.semibold)).foregroundStyle(.white)
                    PhotosPicker(selection: $item, matching: .images) {
                        Label(l.pick, systemImage: "doc.text.viewfinder")
                            .font(.headline).frame(maxWidth: .infinity).padding()
                            .background(Brand.gold).foregroundStyle(Brand.navy)
                            .clipShape(RoundedRectangle(cornerRadius: 14))
                    }
                    .accessibilityHint(l.tagline)
                    if busy { ProgressView(l.reading).tint(.white).foregroundStyle(.white) }
                    if let error { Text(error).foregroundStyle(.white).padding().background(.red.opacity(0.35)).clipShape(RoundedRectangle(cornerRadius: 10)) }
                    if let r = reading { ReadingCard(reading: r, l: l) }
                }
                .padding()
            }
            .background(Brand.navy.ignoresSafeArea())
            .navigationTitle(l.title)
            .toolbarColorScheme(.dark, for: .navigationBar)
            .toolbarBackground(Brand.navy, for: .navigationBar)
            .toolbar {
                Button(es ? "EN" : "ES") { es.toggle() }.foregroundStyle(Brand.gold)
                    .accessibilityLabel(es ? "Switch to English" : "Cambiar a español")
            }
            .onChange(of: item) { _, newItem in Task { await load(newItem) } }
            .alert(l.consentTitle, isPresented: $askConsent) {
                Button(l.consentYes) { Task { await run { try await reader.readInCloud(text) } } }
                Button(l.consentNo, role: .cancel) {}
            } message: { Text(l.consentBody) }
        }
    }

    private func load(_ newItem: PhotosPickerItem?) async {
        guard let data = try? await newItem?.loadTransferable(type: Data.self), let image = UIImage(data: data) else { return }
        reading = nil; error = nil; busy = true
        text = (try? await Reader.recognizeText(in: image)) ?? ""
        busy = false
        guard !text.isEmpty else { error = l.failed; return }
        if reader.onDeviceAvailable { await run { try await reader.readOnDevice(text) } }
        else { askConsent = true } // never send anything without a tap
    }

    private func run(_ work: () async throws -> Reading?) async {
        busy = true; defer { busy = false }
        do { reading = try await work(); if reading == nil { error = l.failed } }
        catch { self.error = l.failed }
    }
}

struct ReadingCard: View {
    let reading: Reading
    let l: L

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Label(reading.source == .device ? l.onDevice : l.inCloud,
                  systemImage: reading.source == .device ? "iphone" : "cloud")
                .font(.footnote).foregroundStyle(Brand.navy)
            Text(reading.summary).font(.body)
            Text(l.todo).font(.headline)
            ForEach(reading.actions) { a in
                VStack(alignment: .leading, spacing: 4) {
                    Text(a.title).font(.body.weight(.semibold))
                    if let due = a.due {
                        Label("\(due) · \(l.verified)", systemImage: "checkmark.seal").font(.caption).foregroundStyle(.green)
                    } else if a.dateCheck == .removed {
                        Label(l.removed, systemImage: "exclamationmark.triangle").font(.caption).foregroundStyle(.orange)
                    }
                }
            }
            if !reading.questions.isEmpty {
                Text(l.ask).font(.headline)
                ForEach(reading.questions, id: \.self) { Text("• \($0)") }
            }
        }
        .padding()
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(.white)
        .overlay(RoundedRectangle(cornerRadius: 16).stroke(Brand.gold, lineWidth: 2))
        .clipShape(RoundedRectangle(cornerRadius: 16))
        .foregroundStyle(Brand.navy)
    }
}

// Local, single-use Media Desk helper. The caller supplies only a private working directory
// containing re-encoded stills or a bounded PCM excerpt. No permission or model downloads.
import Foundation
import Vision
import AVFoundation
import Speech

struct Finding: Encodable {
    let text: String
    let start: Double
    let end: Double
}

struct VisualLabel: Encodable {
    let id: String
    let confidence: Double
}

struct VisualImage: Encodable {
    let labels: [VisualLabel]
}

struct VisualResult: Encodable {
    let images: [VisualImage]
}

@available(macOS 11.0, *)
func classify(_ folder: URL) throws -> VisualResult? {
    var images: [VisualImage] = []
    for index in 0..<24 {
        let url = folder.appendingPathComponent("j\(index).jpg")
        if !FileManager.default.fileExists(atPath: url.path) { break }
        let request = VNClassifyImageRequest()
        try VNImageRequestHandler(url: url).perform([request])
        let top = (request.results ?? [])
            .sorted { $0.confidence > $1.confidence }
            .prefix(12)
        images.append(VisualImage(labels: top.map {
            VisualLabel(id: $0.identifier, confidence: Double($0.confidence))
        }))
    }
    return images.isEmpty ? nil : VisualResult(images: images)
}

func frame(_ url: URL, _ offset: Double) throws -> Finding? {
    let read = VNRecognizeTextRequest()
    read.recognitionLevel = .accurate
    read.recognitionLanguages = ["zh-Hans", "zh-Hant", "en-US"]
    read.usesLanguageCorrection = false
    read.minimumTextHeight = 0.018
    try VNImageRequestHandler(url: url).perform([read])
    let lines = (read.results ?? []).compactMap { observation -> String? in
        guard observation.boundingBox.midY < 0.52, let word = observation.topCandidates(1).first,
              word.confidence >= 0.45 else { return nil }
        return word.string.trimmingCharacters(in: .whitespacesAndNewlines)
    }.filter { !$0.isEmpty }
    guard !lines.isEmpty else { return nil }
    return Finding(text: lines.prefix(4).joined(separator: "\n"), start: offset, end: offset)
}

@available(macOS 26.0, *)
func speech(_ url: URL, language: String) async throws -> Finding? {
    guard SpeechTranscriber.isAvailable,
          let locale = await SpeechTranscriber.installedLocales.first(where: {
              $0.identifier.replacingOccurrences(of: "_", with: "-") == language
          }) else { exit(4) }
    let transcriber = SpeechTranscriber(locale: locale, preset: .transcription)
    let analyzer = SpeechAnalyzer(modules: [transcriber])
    let input = try AVAudioFile(forReading: url)
    try await analyzer.start(inputAudioFile: input, finishAfterFile: true)
    for try await record in transcriber.results {
        let value = String(record.text.characters).trimmingCharacters(in: .whitespacesAndNewlines)
        if !value.isEmpty {
            return Finding(text: value, start: record.range.start.seconds, end: record.range.end.seconds)
        }
    }
    return nil
}

@main enum ReadOpening {
    static func main() async {
        guard CommandLine.arguments.count == 2 else { exit(2) }
        let folder = URL(fileURLWithPath: FileManager.default.currentDirectoryPath, isDirectory: true)
        do {
            let mode = CommandLine.arguments[1]
            if mode == "classify" {
                guard #available(macOS 11.0, *) else { exit(4) }
                guard let classified = try classify(folder) else { exit(3) }
                FileHandle.standardOutput.write(try JSONEncoder().encode(classified))
                return
            }
            var result: Finding?
            if mode == "ocr" {
                for i in 1...60 {
                    let image = folder.appendingPathComponent("f\(i).png")
                    if !FileManager.default.fileExists(atPath: image.path) { break }
                    result = try autoreleasepool { try frame(image, Double(i - 1) / 2) }
                    if result != nil { break }
                }
            } else {
                guard #available(macOS 26.0, *), mode == "zh-CN" || mode == "en-US" else { exit(4) }
                result = try await speech(folder.appendingPathComponent("opening.wav"), language: mode)
            }
            guard let result else { exit(3) }
            FileHandle.standardOutput.write(try JSONEncoder().encode(result))
        } catch { exit(5) }
    }
}

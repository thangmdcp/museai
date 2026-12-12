import Foundation
import Vision
import AVFoundation
import AppKit

// Local evidence only. Landmarks do not certify speaker identity or lip sync.
func analyze(_ path: String) throws -> [String: Any] {
    let asset = AVURLAsset(url: URL(fileURLWithPath: path))
    guard let track = asset.tracks(withMediaType: .video).first else { throw NSError(domain: "Missing video", code: 1) }
    let reader = try AVAssetReader(asset: asset)
    let output = AVAssetReaderTrackOutput(track: track, outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA])
    reader.add(output)
    guard reader.startReading() else { throw reader.error ?? NSError(domain: "Video reader", code: 1) }
    let transform = track.preferredTransform
    let orientation: CGImagePropertyOrientation = abs(transform.b) > 0.5 ? (transform.b > 0 ? .right : .left) : (transform.a < 0 ? .down : .up)
    var frames = [[String: Any]]()
    var next = 0.0
    while let sample = output.copyNextSampleBuffer() {
        let time = CMTimeGetSeconds(CMSampleBufferGetPresentationTimeStamp(sample))
        if time + 0.001 < next { continue }
        next = time + 0.095
        guard let buffer = CMSampleBufferGetImageBuffer(sample) else { continue }
        let request = VNDetectFaceLandmarksRequest()
        try VNImageRequestHandler(cvPixelBuffer: buffer, orientation: orientation).perform([request])
        let faces = (request.results ?? []).filter { $0.confidence >= 0.6 }
        frames.append(["time": time, "faces": faces.map { face -> [String: Any] in
            let box = face.boundingBox
            let lips = face.landmarks?.innerLips
            let points = lips?.normalizedPoints ?? []
            let ys = points.map { Double($0.y) }
            let xs = points.map { Double($0.x) }
            let width = (xs.max() ?? 0) - (xs.min() ?? 0)
            let openness = width > 0 ? ((ys.max() ?? 0) - (ys.min() ?? 0)) / width : -1
            return ["confidence": face.confidence, "box": [box.minX, box.minY, box.width, box.height], "mouth": openness]
        }])
    }
    if reader.status == .failed { throw reader.error ?? NSError(domain: "Decode failed", code: 1) }
    return ["frames": frames, "sampleFPS": 10, "identityVerified": false, "lipSyncVerified": false]
}

func inspect(_ path: String) throws -> [String: Any] {
    let request = VNDetectFaceRectanglesRequest()
    try VNImageRequestHandler(url: URL(fileURLWithPath: path)).perform([request])
    let faces = (request.results ?? []).filter { $0.confidence >= 0.6 }
    return ["faceCount": faces.count, "identityVerified": false]
}

func split(_ input: String, _ columns: Int, _ rows: Int, _ directory: String) throws -> [String: Any] {
    guard (1...4).contains(columns), (1...8).contains(rows),
          let image = NSImage(contentsOfFile: input), let cg = image.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
        throw NSError(domain: "Invalid cast image", code: 1)
    }
    try FileManager.default.createDirectory(atPath: directory, withIntermediateDirectories: true)
    var paths = [String]()
    for row in 0..<rows { for col in 0..<columns {
        let width = cg.width / columns, height = cg.height / rows
        // CG image cropping uses pixel coordinates from the upper-left.
        guard let part = cg.cropping(to: CGRect(x: col * width, y: row * height, width: width, height: height)),
              let png = NSBitmapImageRep(cgImage: part).representation(using: .png, properties: [:]) else {
            throw NSError(domain: "Cannot crop cast", code: 1)
        }
        let path = URL(fileURLWithPath: directory).appendingPathComponent("role_\(row * columns + col).png")
        try png.write(to: path, options: .atomic)
        paths.append(path.path)
    }}
    return ["paths": paths]
}

do {
    let args = CommandLine.arguments
    guard args.count >= 3 else { throw NSError(domain: "Usage: FaceQuality analyze video | split image columns rows directory", code: 1) }
    let result: [String: Any]
    if args[1] == "analyze" { result = try analyze(args[2]) }
    else if args[1] == "inspect" { result = try inspect(args[2]) }
    else if args[1] == "split", args.count == 6, let columns = Int(args[3]), let rows = Int(args[4]) {
        result = try split(args[2], columns, rows, args[5])
    } else { throw NSError(domain: "Invalid arguments", code: 1) }
    let data = try JSONSerialization.data(withJSONObject: result, options: [.sortedKeys])
    FileHandle.standardOutput.write(data)
} catch {
    FileHandle.standardError.write(Data("\(error)\n".utf8))
    exit(1)
}

import AVFoundation
import CoreAudio
import CoreMedia
import Foundation
import ScreenCaptureKit

@available(macOS 13.0, *)
final class AudioCapture: NSObject, SCStreamOutput, SCStreamDelegate {
  private let queue = DispatchQueue(label: "wisp-desktop.sck-audio")
  private var stream: SCStream?
  private let output = FileHandle.standardOutput

  func start() async throws {
    let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
    guard let display = content.displays.first else {
      throw CaptureError.noDisplay
    }

    let filter = SCContentFilter(display: display, excludingWindows: [])
    let configuration = SCStreamConfiguration()
    configuration.capturesAudio = true
    configuration.excludesCurrentProcessAudio = true
    configuration.sampleRate = 16_000
    configuration.channelCount = 1
    configuration.width = 2
    configuration.height = 2
    configuration.minimumFrameInterval = CMTime(value: 1, timescale: 1)

    let stream = SCStream(filter: filter, configuration: configuration, delegate: self)
    try stream.addStreamOutput(self, type: .audio, sampleHandlerQueue: queue)
    try await stream.startCapture()
    self.stream = stream

    fputs("ScreenCaptureKit audio capture started\n", stderr)
    await withCheckedContinuation { (_: CheckedContinuation<Void, Never>) in }
  }

  func stream(_ stream: SCStream, didStopWithError error: Error) {
    fputs("ScreenCaptureKit stopped: \(error.localizedDescription)\n", stderr)
    Darwin.exit(1)
  }

  func stream(_ stream: SCStream, didOutputSampleBuffer sampleBuffer: CMSampleBuffer, of type: SCStreamOutputType) {
    guard type == .audio, sampleBuffer.isValid, CMSampleBufferDataIsReady(sampleBuffer) else {
      return
    }

    do {
      let pcm = try convertToInt16Mono(sampleBuffer)
      if !pcm.isEmpty {
        output.write(pcm)
      }
    } catch {
      fputs("Audio conversion failed: \(error.localizedDescription)\n", stderr)
    }
  }

  private func convertToInt16Mono(_ sampleBuffer: CMSampleBuffer) throws -> Data {
    guard let formatDescription = CMSampleBufferGetFormatDescription(sampleBuffer),
          let formatPointer = CMAudioFormatDescriptionGetStreamBasicDescription(formatDescription) else {
      throw CaptureError.missingFormat
    }

    let format = formatPointer.pointee
    let channels = max(1, Int(format.mChannelsPerFrame))
    let bytesPerSample = max(1, Int(format.mBitsPerChannel / 8))
    let isFloat = (format.mFormatFlags & kAudioFormatFlagIsFloat) != 0
    let isSignedInteger = (format.mFormatFlags & kAudioFormatFlagIsSignedInteger) != 0

    var blockBuffer: CMBlockBuffer?
    var audioBufferList = AudioBufferList(
      mNumberBuffers: 1,
      mBuffers: AudioBuffer(mNumberChannels: 0, mDataByteSize: 0, mData: nil)
    )

    let status = CMSampleBufferGetAudioBufferListWithRetainedBlockBuffer(
      sampleBuffer,
      bufferListSizeNeededOut: nil,
      bufferListOut: &audioBufferList,
      bufferListSize: MemoryLayout<AudioBufferList>.size,
      blockBufferAllocator: nil,
      blockBufferMemoryAllocator: nil,
      flags: 0,
      blockBufferOut: &blockBuffer
    )

    guard status == noErr else {
      throw CaptureError.audioBufferList(status)
    }

    let buffer = audioBufferList.mBuffers
    guard let data = buffer.mData else {
      return Data()
    }

    let byteCount = Int(buffer.mDataByteSize)
    let frameSize = max(bytesPerSample * channels, Int(format.mBytesPerFrame))
    let frameCount = byteCount / frameSize
    var output = Data(capacity: frameCount * 2)

    for frame in 0..<frameCount {
      var mixed = 0.0
      for channel in 0..<channels {
        let offset = frame * frameSize + channel * bytesPerSample
        mixed += sampleValue(data: data, offset: offset, bytesPerSample: bytesPerSample, isFloat: isFloat, isSignedInteger: isSignedInteger)
      }
      let mono = max(-1.0, min(1.0, mixed / Double(channels)))
      var intSample = Int16(mono * Double(Int16.max))
      withUnsafeBytes(of: &intSample) { output.append(contentsOf: $0) }
    }

    return output
  }

  private func sampleValue(
    data: UnsafeMutableRawPointer,
    offset: Int,
    bytesPerSample: Int,
    isFloat: Bool,
    isSignedInteger: Bool
  ) -> Double {
    let pointer = data.advanced(by: offset)

    if isFloat && bytesPerSample == 4 {
      return Double(pointer.load(as: Float.self))
    }
    if isFloat && bytesPerSample == 8 {
      return pointer.load(as: Double.self)
    }
    if bytesPerSample == 2 {
      let value = pointer.load(as: Int16.self)
      return Double(value) / Double(Int16.max)
    }
    if bytesPerSample == 4 {
      let value = pointer.load(as: Int32.self)
      return Double(value) / Double(Int32.max)
    }
    if bytesPerSample == 1 {
      let value = isSignedInteger ? Int(pointer.load(as: Int8.self)) : Int(pointer.load(as: UInt8.self)) - 128
      return Double(value) / 128.0
    }

    return 0
  }
}

enum CaptureError: LocalizedError {
  case noDisplay
  case missingFormat
  case audioBufferList(OSStatus)

  var errorDescription: String? {
    switch self {
    case .noDisplay:
      return "No display available for ScreenCaptureKit."
    case .missingFormat:
      return "Missing audio format in ScreenCaptureKit sample."
    case .audioBufferList(let status):
      return "CMSampleBufferGetAudioBufferListWithRetainedBlockBuffer failed with status \(status)."
    }
  }
}

@main
struct SCKCaptureMain {
  static func main() async {
    guard #available(macOS 13.0, *) else {
      fputs("Native system audio requires macOS 13 Ventura or newer.\n", stderr)
      Darwin.exit(1)
    }

    do {
      try await AudioCapture().start()
    } catch {
      fputs("ScreenCaptureKit audio capture failed: \(error.localizedDescription)\n", stderr)
      Darwin.exit(1)
    }
  }
}

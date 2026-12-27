// On-device translation with Apple's Translation framework ("On this phone" provider,
// docs/design/translation.md 4.4). Exposed to JS as NativeModules.OnDeviceTranslation
// through the legacy-module interop layer; the methods are declared in
// OnDeviceTranslationBridge.m.
//
// The app targets iOS 15.1 while Translation exists from iOS 17.4/18 (on a Mac, for an app
// built with Mac Catalyst, from macOS 26), so every use is gated with #available and the
// framework is weak-linked (OTHER_LDFLAGS).
//
// Privacy: source and translated text never appear in a log line or an error message.

import Foundation
import React
import SwiftUI
import Translation
import UIKit

// MARK: - Errors

private struct ModuleError: Error {
  let code: String
  let message: String

  static let badArgs = ModuleError(code: "E_BAD_ARGS", message: "Invalid arguments")
  static let unsupported = ModuleError(
    code: "E_UNSUPPORTED", message: "On-device translation is not available for this language or model")
  static let notInstalled = ModuleError(code: "E_NOT_INSTALLED", message: "The language is not downloaded yet")
  static let cancelled = ModuleError(code: "E_CANCELLED", message: "Translation was cancelled")
  static let declined = ModuleError(code: "E_DOWNLOAD_DECLINED", message: "The language download was declined")
  static let noWindow = ModuleError(code: "E_NO_WINDOW", message: "No active window to host the translation")
  static let downloadPending = ModuleError(
    code: "E_DOWNLOAD_PENDING", message: "The language download has not finished yet")

  static func internalError(_ message: String) -> ModuleError {
    ModuleError(code: "E_INTERNAL", message: message)
  }
}

private enum Model: String {
  case standard = "default"
  case highFidelity = "high-fidelity"

  /// highFidelity needs the strategy API (iOS 26.4+); without it the system decides.
  var isAvailable: Bool {
    if self == .standard { return true }
    if #available(iOS 26.4, *) { return true }
    return false
  }
}

private enum Target: String {
  case hans = "zh-Hans"
  case hant = "zh-Hant"

  /// Tried in order; the first one the system does not call unsupported wins.
  var identifiers: [String] {
    switch self {
    case .hans: return ["zh-Hans", "zh-CN"]
    case .hant: return ["zh-Hant", "zh-TW"]
    }
  }
}

// MARK: - Promise that settles once

/// cancel() rejects a job at once while its work may still finish later; this makes the
/// later settle a no-op.
private final class PromiseOnce: @unchecked Sendable {
  private let lock = NSLock()
  private var blocks: (RCTPromiseResolveBlock, RCTPromiseRejectBlock)?

  init(_ resolve: @escaping RCTPromiseResolveBlock, _ reject: @escaping RCTPromiseRejectBlock) {
    blocks = (resolve, reject)
  }

  func resolve(_ value: Any?) {
    take()?.0(value)
  }

  func reject(_ error: ModuleError) {
    // No NSError is passed: its userInfo could carry framework details into JS.
    take()?.1(error.code, error.message, nil)
  }

  private func take() -> (RCTPromiseResolveBlock, RCTPromiseRejectBlock)? {
    lock.lock()
    defer { lock.unlock() }
    let taken = blocks
    blocks = nil
    return taken
  }
}

// MARK: - Module

@objc(OnDeviceTranslation)
final class OnDeviceTranslation: NSObject {
  private struct Job {
    let task: Task<Void, Never>
    let promise: PromiseOnce
  }

  private let lock = NSLock()
  /// Last queued job; each new job waits for it, so only one runs at a time.
  private var tail: Task<Void, Never>?
  /// Translate jobs by requestId, for cancel().
  private var jobs: [String: Job] = [:]

  @objc static func requiresMainQueueSetup() -> Bool {
    false
  }

  @objc(getInfo:rejecter:)
  func getInfo(
    _ resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    var engine = "none"
    var highFidelity = false
    if #available(iOS 18.0, macCatalyst 26.0, *) { engine = "apple" }
    if #available(iOS 26.4, *) { highFidelity = true }
    resolve(["engine": engine, "highFidelity": highFidelity])
  }

  @objc(getStatus:model:resolver:rejecter:)
  func getStatus(
    _ target: String,
    model: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    let promise = PromiseOnce(resolve, reject)
    guard let target = Target(rawValue: target), let model = Model(rawValue: model) else {
      promise.reject(.badArgs)
      return
    }
    guard #available(iOS 18.0, macCatalyst 26.0, *), model.isAvailable else {
      promise.resolve("unsupported")
      return
    }
    // Read-only and cheap, so not queued behind a running translation.
    Task {
      promise.resolve(await AppleEngine.status(target: target, model: model))
    }
  }

  @objc(prepare:model:options:resolver:rejecter:)
  func prepare(
    _ target: String,
    model: String,
    options: NSDictionary?,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    // options.allowCellular is ignored: the system decides how the download runs.
    let promise = PromiseOnce(resolve, reject)
    guard let target = Target(rawValue: target), let model = Model(rawValue: model) else {
      promise.reject(.badArgs)
      return
    }
    guard #available(iOS 18.0, macCatalyst 26.0, *), model.isAvailable else {
      promise.reject(.unsupported)
      return
    }
    _ = enqueue(requestId: nil, promise: promise) {
      try await AppleEngine.prepare(target: target, model: model)
      return nil
    }
  }

  @objc(translate:texts:target:model:resolver:rejecter:)
  func translate(
    _ requestId: String,
    texts: [Any],
    target: String,
    model: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    let promise = PromiseOnce(resolve, reject)
    let strings = texts.compactMap { $0 as? String }
    guard !requestId.isEmpty, strings.count == texts.count,
          let target = Target(rawValue: target), let model = Model(rawValue: model)
    else {
      promise.reject(.badArgs)
      return
    }
    guard #available(iOS 18.0, macCatalyst 26.0, *), model.isAvailable else {
      promise.reject(.unsupported)
      return
    }
    let queued = enqueue(requestId: requestId, promise: promise) {
      let results = try await AppleEngine.translate(texts: strings, target: target, model: model)
      return results.map { $0.map { $0 as Any } ?? NSNull() }
    }
    if !queued {
      // The same requestId is already in flight.
      promise.reject(.badArgs)
    }
  }

  @objc(cancel:resolver:rejecter:)
  func cancel(
    _ requestId: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    lock.lock()
    let job = jobs.removeValue(forKey: requestId)
    lock.unlock()
    if let job {
      job.task.cancel()
      job.promise.reject(.cancelled)
    }
    resolve(nil)
  }

  @objc(deleteModel:resolver:rejecter:)
  func deleteModel(
    _ target: String,
    resolver resolve: @escaping RCTPromiseResolveBlock,
    rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    // Apple's languages are shared system-wide and managed in Settings > Apps > Translate.
    reject("E_UNSUPPORTED", "Languages are managed in Settings > Apps > Translate", nil)
  }

  /// Queues work behind the previous job. Returns false when requestId is already in use.
  private func enqueue(
    requestId: String?,
    promise: PromiseOnce,
    work: @escaping () async throws -> Any?
  ) -> Bool {
    lock.lock()
    defer { lock.unlock() }
    if let requestId, jobs[requestId] != nil { return false }
    let previous = tail
    let task = Task {
      // Awaiting the previous task does not cancel it, and is not cut short by our own
      // cancellation, so jobs never overlap.
      await previous?.value
      defer {
        if let requestId { self.finishJob(requestId, promise: promise) }
      }
      if Task.isCancelled {
        promise.reject(.cancelled)
        return
      }
      do {
        promise.resolve(try await work())
      } catch {
        promise.reject(Task.isCancelled ? .cancelled : mapError(error))
      }
    }
    tail = task
    if let requestId { jobs[requestId] = Job(task: task, promise: promise) }
    return true
  }

  private func finishJob(_ requestId: String, promise: PromiseOnce) {
    lock.lock()
    // After cancel() the id is free again; a newer job reusing it must stay cancellable.
    if jobs[requestId]?.promise === promise { jobs.removeValue(forKey: requestId) }
    lock.unlock()
  }
}

// MARK: - Error mapping

private func isCancellation(_ error: Error) -> Bool {
  if error is CancellationError { return true }
  if #available(iOS 26.0, *) {
    if case TranslationError.alreadyCancelled = error { return true }
  }
  let ns = error as NSError
  return ns.domain == NSCocoaErrorDomain && ns.code == NSUserCancelledError
}

private func mapError(_ error: Error) -> ModuleError {
  if let error = error as? ModuleError { return error }
  if isCancellation(error) { return .cancelled }
  guard #available(iOS 18.0, macCatalyst 26.0, *) else { return .internalError("Translation failed") }
  if #available(iOS 26.0, *) {
    if case TranslationError.notInstalled = error { return .notInstalled }
  }
  if case TranslationError.unsupportedLanguagePairing = error { return .unsupported }
  if case TranslationError.unsupportedSourceLanguage = error { return .unsupported }
  if case TranslationError.unsupportedTargetLanguage = error { return .unsupported }
  if let error = error as? TranslationError {
    // Apple's fixed descriptions; they do not contain the text being translated.
    return .internalError(error.errorDescription ?? "Translation failed")
  }
  // Unknown errors: domain and code only, never a description that might quote input.
  let ns = error as NSError
  return .internalError("Translation failed (\(ns.domain) \(ns.code))")
}

// MARK: - Apple Translation

/// Holds a non-Sendable value for a @Sendable cancellation handler.
private final class UncheckedBox<Value>: @unchecked Sendable {
  let value: Value
  init(_ value: Value) { self.value = value }
}

@available(iOS 18.0, macCatalyst 26.0, *)
private enum AppleEngine {
  static let source = Locale.Language(identifier: "en")
  /// How long prepare() waits for a download the reader accepted to finish.
  static let downloadWaitSeconds: TimeInterval = 120

  @available(iOS 26.4, *)
  static func strategy(_ model: Model) -> TranslationSession.Strategy {
    // Pinned: SDK 26.4+ otherwise defaults to highFidelity on Apple Intelligence devices.
    model == .highFidelity ? .highFidelity : .lowLatency
  }

  static func availability(_ model: Model) -> LanguageAvailability {
    if #available(iOS 26.4, *) {
      return LanguageAvailability(preferredStrategy: strategy(model))
    }
    return LanguageAvailability()
  }

  /// The first candidate identifier the system supports, with its status.
  static func resolve(_ target: Target, model: Model) async -> (Locale.Language, LanguageAvailability.Status) {
    let checker = availability(model)
    var first: Locale.Language?
    for identifier in target.identifiers {
      let language = Locale.Language(identifier: identifier)
      if first == nil { first = language }
      let status = await checker.status(from: source, to: language)
      if status != .unsupported { return (language, status) }
    }
    return (first ?? Locale.Language(identifier: target.rawValue), .unsupported)
  }

  static func status(target: Target, model: Model) async -> String {
    switch await resolve(target, model: model).1 {
    case .installed: return "installed"
    case .supported: return "downloadable"
    case .unsupported: return "unsupported"
    @unknown default: return "unsupported"
    }
  }

  /// Throws unless the language is installed; translate must never trigger a download.
  static func installedLanguage(_ target: Target, model: Model) async throws -> Locale.Language {
    let (language, status) = await resolve(target, model: model)
    switch status {
    case .installed: return language
    case .supported: throw ModuleError.notInstalled
    case .unsupported: throw ModuleError.unsupported
    @unknown default: throw ModuleError.unsupported
    }
  }

  static func translate(texts: [String], target: Target, model: Model) async throws -> [String?] {
    // Checked on every version: on iOS 18-25 a view session would otherwise show the
    // download sheet in the middle of reading.
    let language = try await installedLanguage(target, model: model)
    try Task.checkCancellation()

    if #available(iOS 26.0, *) {
      let session: TranslationSession
      if #available(iOS 26.4, *) {
        session = TranslationSession(installedSource: source, target: language, preferredStrategy: strategy(model))
      } else {
        session = TranslationSession(installedSource: source, target: language)
      }
      let box = UncheckedBox(session)
      return try await withTaskCancellationHandler {
        try await translateItems(texts, session: box.value)
      } onCancel: {
        box.value.cancel()
      }
    }

    let configuration = TranslationSession.Configuration(source: source, target: language)
    return try await HostedSession.run(configuration: configuration) { session in
      try await translateItems(texts, session: session)
    }
  }

  static func prepare(target: Target, model: Model) async throws {
    let (language, status) = await resolve(target, model: model)
    switch status {
    case .installed: return
    case .supported: break
    case .unsupported: throw ModuleError.unsupported
    @unknown default: throw ModuleError.unsupported
    }

    let configuration: TranslationSession.Configuration
    if #available(iOS 26.4, *) {
      configuration = TranslationSession.Configuration(
        source: source, target: language, preferredStrategy: strategy(model))
    } else {
      configuration = TranslationSession.Configuration(source: source, target: language)
    }

    do {
      try await HostedSession.run(configuration: configuration) { session in
        try await session.prepareTranslation()
      }
    } catch {
      if Task.isCancelled { throw ModuleError.cancelled }
      let mapped = mapError(error)
      switch mapped.code {
      case "E_CANCELLED":
        // prepare has no requestId, so we never cancel it ourselves: a cancellation here
        // came from Apple's sheet, i.e. the reader dismissed or declined it.
        throw ModuleError.declined
      case "E_INTERNAL":
        throw ModuleError(code: "E_DOWNLOAD_FAILED", message: mapped.message)
      default:
        throw mapped
      }
    }

    // prepareTranslation() also returns while a download is still running, so wait until
    // the language is usable; translate() would otherwise reject E_NOT_INSTALLED.
    let checker = availability(model)
    let deadline = Date().addingTimeInterval(downloadWaitSeconds)
    while Date() < deadline {
      if await checker.status(from: source, to: language) == .installed { return }
      try await Task.sleep(nanoseconds: 1_000_000_000)
    }
    throw ModuleError.downloadPending
  }

  /// Errors that mean the whole call failed, not one paragraph. Pairing and target errors
  /// are not among them: installedLanguage() has just confirmed the pair, so here they come
  /// from one paragraph's content (one already in Chinese, say). If no item succeeds the
  /// batch error is still reported.
  static func isWholeCallError(_ error: Error) -> Bool {
    if isCancellation(error) { return true }
    if #available(iOS 26.0, *) {
      if case TranslationError.notInstalled = error { return true }
    }
    return error is ModuleError
  }

  /// Translates in one batch, mapping responses back by clientIdentifier. If the batch
  /// fails on content, retries item by item so one bad paragraph only costs itself (null).
  static func translateItems(_ texts: [String], session: TranslationSession) async throws -> [String?] {
    var results = [String?](repeating: nil, count: texts.count)
    var pending: [Int] = []
    for (index, text) in texts.enumerated() {
      // Blank items have nothing to translate and would fail the batch.
      if text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
        results[index] = text
      } else {
        pending.append(index)
      }
    }
    if pending.isEmpty { return results }

    let requests = pending.map {
      TranslationSession.Request(sourceText: texts[$0], clientIdentifier: String($0))
    }
    do {
      let responses = try await session.translations(from: requests)
      for response in responses {
        if let id = response.clientIdentifier, let index = Int(id), results.indices.contains(index) {
          results[index] = response.targetText
        }
      }
      return results
    } catch {
      if Task.isCancelled || isWholeCallError(error) { throw error }
      var anySucceeded = false
      for index in pending {
        try Task.checkCancellation()
        do {
          results[index] = try await session.translate(texts[index]).targetText
          anySucceeded = true
        } catch let itemError {
          if Task.isCancelled || isWholeCallError(itemError) { throw itemError }
        }
      }
      // Nothing worked at all: report the batch error rather than a page of nulls.
      if !anySucceeded { throw error }
      return results
    }
  }
}

// MARK: - Hidden SwiftUI host (needed for prepare, and for translate on iOS 18-25)

/// Resumes a continuation exactly once, whether the work, cancellation or the start
/// watchdog gets there first, and whether or not the continuation is attached yet.
private final class ResumeOnce<T: Sendable>: @unchecked Sendable {
  private let lock = NSLock()
  private var continuation: CheckedContinuation<T, Error>?
  private var pending: Result<T, Error>?
  private var finished = false
  private var started = false

  var hasStarted: Bool {
    lock.lock()
    defer { lock.unlock() }
    return started
  }

  /// True only the first time, so a re-fired .translationTask does not run the work twice.
  func begin() -> Bool {
    lock.lock()
    defer { lock.unlock() }
    if started || finished { return false }
    started = true
    return true
  }

  func attach(_ continuation: CheckedContinuation<T, Error>) {
    lock.lock()
    if let result = pending {
      pending = nil
      lock.unlock()
      continuation.resume(with: result)
      return
    }
    self.continuation = continuation
    lock.unlock()
  }

  func finish(_ result: Result<T, Error>) {
    lock.lock()
    if finished {
      lock.unlock()
      return
    }
    finished = true
    if let continuation {
      self.continuation = nil
      lock.unlock()
      continuation.resume(with: result)
    } else {
      pending = result
      lock.unlock()
    }
  }
}

@available(iOS 18.0, macCatalyst 26.0, *)
private struct SessionHostView: View {
  let configuration: TranslationSession.Configuration
  let action: (TranslationSession) async -> Void
  let onGone: () -> Void
  // Starts nil and is set on appear, so the task fires once the view is in a window.
  @State private var active: TranslationSession.Configuration?

  init(
    configuration: TranslationSession.Configuration,
    action: @escaping (TranslationSession) async -> Void,
    onGone: @escaping () -> Void
  ) {
    self.configuration = configuration
    self.action = action
    self.onGone = onGone
  }

  var body: some View {
    Color.clear
      .accessibilityHidden(true)
      .translationTask(active, action: action)
      .onAppear { active = configuration }
      // The session dies with the view. Ending the job here does not depend on Apple's
      // API honouring the cancellation.
      .onDisappear { onGone() }
  }
}

@available(iOS 18.0, macCatalyst 26.0, *)
@MainActor
private enum HostedSession {
  /// If the host view never gets its session (no appearance), fail instead of blocking
  /// the job queue forever. Only covers the start: a download sheet may take minutes.
  static let startTimeoutNanoseconds: UInt64 = 15_000_000_000

  /// A TranslationSession on iOS 18-25 only exists inside a view's .translationTask and
  /// dies with the view, so a tiny hidden UIHostingController is attached to the topmost
  /// view controller for the duration of the job. isHidden (as expo-translate-text and
  /// Bluesky's fork do) still lets the task run and Apple's sheet present, because the
  /// controller stays in the window's controller hierarchy.
  static func run<T: Sendable>(
    configuration: TranslationSession.Configuration,
    body: @escaping (TranslationSession) async throws -> T
  ) async throws -> T {
    try Task.checkCancellation()
    guard let parent = presentingController() else { throw ModuleError.noWindow }

    let once = ResumeOnce<T>()
    let host = UIHostingController(rootView: SessionHostView(
      configuration: configuration,
      action: { session in
        guard once.begin() else { return }
        do {
          once.finish(.success(try await body(session)))
        } catch {
          once.finish(.failure(error))
        }
      },
      onGone: { once.finish(.failure(ModuleError.noWindow)) }
    ))
    host.view.frame = CGRect(x: 0, y: 0, width: 1, height: 1)
    host.view.isHidden = true
    host.view.isUserInteractionEnabled = false
    host.view.backgroundColor = .clear
    parent.addChild(host)
    parent.view.addSubview(host.view)
    host.didMove(toParent: parent)

    let watchdog = Task {
      try? await Task.sleep(nanoseconds: startTimeoutNanoseconds)
      if !Task.isCancelled && !once.hasStarted {
        once.finish(.failure(ModuleError.noWindow))
      }
    }
    defer {
      watchdog.cancel()
      // Removing the view also cancels SwiftUI's task, which stops any work still running.
      host.willMove(toParent: nil)
      host.view.removeFromSuperview()
      host.removeFromParent()
    }

    do {
      return try await withTaskCancellationHandler {
        try await withCheckedThrowingContinuation { continuation in
          once.attach(continuation)
        }
      } onCancel: {
        once.finish(.failure(CancellationError()))
      }
    } catch {
      // The controller we were attached to left the window (a full-screen modal covered
      // it, say), which cancelled SwiftUI's task: that is no window, not a cancellation by
      // JS and not a declined download. E_NO_WINDOW is retried.
      if !Task.isCancelled && host.view.window == nil && isCancellation(error) {
        throw ModuleError.noWindow
      }
      throw error
    }
  }

  /// Topmost view controller of the key window in the foreground-active scene, so a
  /// download sheet can present even while a React Native modal is up.
  static func presentingController() -> UIViewController? {
    let scene = UIApplication.shared.connectedScenes
      .compactMap { $0 as? UIWindowScene }
      .first { $0.activationState == .foregroundActive }
    guard let scene else { return nil }
    let window = scene.windows.first { $0.isKeyWindow } ?? scene.windows.first { !$0.isHidden }
    guard var top = window?.rootViewController else { return nil }
    while let presented = top.presentedViewController, !presented.isBeingDismissed {
      top = presented
    }
    return top.isViewLoaded ? top : nil
  }
}

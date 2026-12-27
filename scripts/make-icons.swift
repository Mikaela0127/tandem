// Draws Tandem's app icon and logo and writes every size the Android, iOS and Mac apps
// use. Run from anywhere, on macOS:
//
//   swift scripts/make-icons.swift
//
// The mark is two rounded bars, one above the other and offset, like a line of original
// text and its translation, in two colours on a solid background. It has no text. The
// output file names are the ones the projects already reference, so no project file
// changes when the icon does: change the constants below and run the script again.

import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

// MARK: - Design

struct RGB {
  let r: Int, g: Int, b: Int
  var hex: String { String(format: "#%02X%02X%02X", r, g, b) }
  var cg: CGColor {
    CGColor(
      colorSpace: sRGB, components: [CGFloat(r) / 255, CGFloat(g) / 255, CGFloat(b) / 255, 1])!
  }
}

let sRGB = CGColorSpace(name: CGColorSpace.sRGB)!

let background = RGB(r: 0x1B, g: 0x27, b: 0x40)  // deep ink blue
let originalColour = RGB(r: 0xF5, g: 0xEF, b: 0xE3)  // the original line: paper white
let translationColour = RGB(r: 0xF0, g: 0xA2, b: 0x3B)  // the translation: amber
let white = RGB(r: 0xFF, g: 0xFF, b: 0xFF)

// The bars in unit coordinates of the icon's visible square, y downwards.
struct Bar {
  let x0: CGFloat, x1: CGFloat, yCentre: CGFloat
}
let barHeight: CGFloat = 0.13
let bars = [
  Bar(x0: 0.20, x1: 0.70, yCentre: 0.405),  // original
  Bar(x0: 0.30, x1: 0.80, yCentre: 0.595),  // translation, offset to the right
]

// MARK: - Drawing

enum Plate {
  case none  // transparent around the bars
  case square  // full bleed, for iOS and the stores, which apply their own mask
  case rounded  // a rounded square with a small transparent margin
  case mac  // the shape of a Mac icon, which has room for a shadow around it
}

// Where Apple's template for the Mac has the visible square, in units of the image side.
let macSquare = CGRect(x: 100.0 / 1024, y: 100.0 / 1024, width: 824.0 / 1024, height: 824.0 / 1024)

// Draws the mark into a `size` x `size` image. `art` is the square, in unit coordinates
// of the image (origin top left), that the bars' unit square maps to.
func render(
  size: Int, plate: Plate, opaque: Bool, art: CGRect = CGRect(x: 0, y: 0, width: 1, height: 1),
  colours: [RGB] = [originalColour, translationColour]
) -> CGImage {
  let info: UInt32 =
    opaque ? CGImageAlphaInfo.noneSkipLast.rawValue : CGImageAlphaInfo.premultipliedLast.rawValue
  let ctx = CGContext(
    data: nil, width: size, height: size, bitsPerComponent: 8, bytesPerRow: 0, space: sRGB,
    bitmapInfo: info)!
  let s = CGFloat(size)
  // Flip to a top-left origin, in units of the image side.
  ctx.translateBy(x: 0, y: s)
  ctx.scaleBy(x: s, y: -s)
  ctx.setShouldAntialias(true)
  ctx.interpolationQuality = .high

  switch plate {
  case .none:
    break
  case .square:
    ctx.setFillColor(background.cg)
    ctx.fill(CGRect(x: 0, y: 0, width: 1, height: 1))
  case .rounded:
    let inset: CGFloat = 2.0 / 48.0
    let rect = CGRect(x: inset, y: inset, width: 1 - 2 * inset, height: 1 - 2 * inset)
    let radius = rect.width * 0.22
    ctx.addPath(CGPath(roundedRect: rect, cornerWidth: radius, cornerHeight: radius, transform: nil))
    ctx.setFillColor(background.cg)
    ctx.fillPath()
  case .mac:
    let radius = macSquare.width * 0.225
    ctx.addPath(CGPath(roundedRect: macSquare, cornerWidth: radius, cornerHeight: radius, transform: nil))
    ctx.setFillColor(background.cg)
    ctx.fillPath()
  }

  for (bar, colour) in zip(bars, colours) {
    let rect = barRect(bar, in: art)
    let r = rect.height / 2
    ctx.addPath(CGPath(roundedRect: rect, cornerWidth: r, cornerHeight: r, transform: nil))
    ctx.setFillColor(colour.cg)
    ctx.fillPath()
  }
  return ctx.makeImage()!
}

func barRect(_ bar: Bar, in art: CGRect) -> CGRect {
  CGRect(
    x: art.minX + bar.x0 * art.width,
    y: art.minY + (bar.yCentre - barHeight / 2) * art.height,
    width: (bar.x1 - bar.x0) * art.width,
    height: barHeight * art.height)
}

// MARK: - Output

let root = URL(fileURLWithPath: #filePath).standardizedFileURL
  .deletingLastPathComponent().deletingLastPathComponent()
let appIconSet = root.appendingPathComponent("ios/CO3/Images.xcassets/AppIcon.appiconset")
let androidRes = root.appendingPathComponent("android/app/src/main/res")
guard FileManager.default.fileExists(atPath: root.appendingPathComponent("package.json").path),
  FileManager.default.fileExists(atPath: appIconSet.appendingPathComponent("Contents.json").path),
  FileManager.default.fileExists(atPath: androidRes.path)
else {
  FileHandle.standardError.write("Cannot find the repository around \(#filePath).\n".data(using: .utf8)!)
  exit(1)
}

var written = 0
func write(_ image: CGImage, _ relativePath: String) {
  let url = root.appendingPathComponent(relativePath)
  try! FileManager.default.createDirectory(
    at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
  let dest = CGImageDestinationCreateWithURL(url as CFURL, UTType.png.identifier as CFString, 1, nil)!
  CGImageDestinationAddImage(dest, image, nil)
  guard CGImageDestinationFinalize(dest) else {
    FileHandle.standardError.write("Could not write \(relativePath)\n".data(using: .utf8)!)
    exit(1)
  }
  written += 1
}

func writeText(_ text: String, _ relativePath: String) {
  try! text.write(to: root.appendingPathComponent(relativePath), atomically: true, encoding: .utf8)
  written += 1
}

// iOS: every image the AppIcon set lists, full bleed and opaque (no alpha channel, which
// App Store Connect requires of the 1024 marketing icon). The ones for the Mac have its shape.
struct IconSet: Decodable {
  struct Image: Decodable {
    let filename: String?
    let idiom: String
    let size: String
    let scale: String
  }
  let images: [Image]
}
let contents = try! JSONDecoder().decode(
  IconSet.self, from: Data(contentsOf: appIconSet.appendingPathComponent("Contents.json")))
for image in contents.images {
  guard let filename = image.filename else { continue }
  let points = Double(image.size.split(separator: "x")[0])!
  let scale = Double(image.scale.dropLast())!
  let pixels = Int((points * scale).rounded())
  write(
    image.idiom == "mac"
      ? render(size: pixels, plate: .mac, opaque: false, art: macSquare)
      : render(size: pixels, plate: .square, opaque: true),
    "ios/CO3/Images.xcassets/AppIcon.appiconset/\(filename)")
}

// Android. Legacy launcher icon (48 dp), and the adaptive icon's layers (108 dp, of
// which the launcher shows the middle 72 dp and keeps the middle 66 dp circle whole).
let densities: [(String, CGFloat)] = [
  ("mdpi", 1), ("hdpi", 1.5), ("xhdpi", 2), ("xxhdpi", 3), ("xxxhdpi", 4),
]
let adaptiveArt = CGRect(x: 18.0 / 108, y: 18.0 / 108, width: 72.0 / 108, height: 72.0 / 108)
for (name, factor) in densities {
  let dir = "android/app/src/main/res/mipmap-\(name)"
  let legacy = Int(48 * factor)
  let layer = Int(108 * factor)
  write(render(size: legacy, plate: .rounded, opaque: false), "\(dir)/ic_launcher.png")
  write(
    render(size: layer, plate: .square, opaque: true, colours: []),
    "\(dir)/ic_launcher_background.png")
  write(
    render(size: layer, plate: .none, opaque: false, art: adaptiveArt),
    "\(dir)/ic_launcher_foreground.png")
  write(
    render(size: layer, plate: .none, opaque: false, art: adaptiveArt, colours: [white, white]),
    "\(dir)/ic_launcher_monochrome.png")
}

// The foreground as a vector drawable and the background colour as a resource, so that
// neither still shows the old logo or colour.
func pillPath(_ rect: CGRect) -> String {
  func f(_ v: CGFloat) -> String {
    var s = String(format: "%.2f", Double(v))
    while s.hasSuffix("0") { s.removeLast() }
    if s.hasSuffix(".") { s.removeLast() }
    return s
  }
  let r = rect.height / 2
  return "M\(f(rect.minX + r)),\(f(rect.minY)) H\(f(rect.maxX - r)) "
    + "A\(f(r)),\(f(r)) 0 0 1 \(f(rect.maxX - r)),\(f(rect.maxY)) "
    + "H\(f(rect.minX + r)) A\(f(r)),\(f(r)) 0 0 1 \(f(rect.minX + r)),\(f(rect.minY)) Z"
}
let vectorArt = CGRect(x: 18, y: 18, width: 72, height: 72)
let vectorPaths = zip(bars, [originalColour, translationColour]).map { bar, colour in
  """
    <path
        android:fillColor="\(colour.hex)"
        android:pathData="\(pillPath(barRect(bar, in: vectorArt)))" />
  """
}
writeText(
  """
  <?xml version="1.0" encoding="utf-8"?>
  <!-- Generated by scripts/make-icons.swift. -->
  <vector xmlns:android="http://schemas.android.com/apk/res/android"
      android:width="108dp"
      android:height="108dp"
      android:viewportWidth="108"
      android:viewportHeight="108">
  \(vectorPaths.joined(separator: "\n"))
  </vector>

  """, "android/app/src/main/res/drawable/ic_launcher_foreground.xml")
writeText(
  """
  <?xml version="1.0" encoding="utf-8"?>
  <!-- Generated by scripts/make-icons.swift. -->
  <resources>
      <color name="ic_launcher_background">\(background.hex)</color>
  </resources>

  """, "android/app/src/main/res/values/ic_launcher_background.xml")

// Store icons (512, full bleed: Google Play applies its own mask) and the in-app logo
// (a rounded square, so it sits on light and dark themes alike).
for path in [
  "android/app/src/main/ic_launcher-playstore.png",
  "android/play_store_512.png",
  "fastlane/metadata/android/en-US/images/icon.png",
] {
  write(render(size: 512, plate: .square, opaque: true), path)
}
write(render(size: 500, plate: .rounded, opaque: false), "main/res/CO3.png")

print("Wrote \(written) files.")

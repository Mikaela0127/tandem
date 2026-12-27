#!/bin/bash
# Builds Tandem for the Mac from the iOS target (Mac Catalyst), and a zip file of it to hand on.
#
#   npm ci && (cd ios && pod install)     once, as for iOS
#   scripts/build-mac-app.sh              prints where the app and the file are
#
# DERIVED_DATA  where Xcode builds (default: ios/build/mac)
# IDENTITY      who signs the app (default: -, a signature that names nobody: macOS then opens
#               a downloaded copy only after the reader has allowed it in System Settings)
# Anything after the script's name goes to xcodebuild.
set -euo pipefail

# The compiler writes the real path, also when the folder is reached through a link.
root="$(cd "$(dirname "$0")/.." && pwd -P)"
derived="${DERIVED_DATA:-$root/ios/build/mac}"
identity="${IDENTITY:--}"
pods="$root/ios/Pods"

# React Native 0.85 ships two of its Mac frameworks with copies where a Mac framework has
# symbolic links, and codesign refuses them ("bundle format is ambiguous"). This puts the
# links back, after making sure that the copies are copies. Nothing for iOS is touched.
link_framework() {
  local framework="$1" name
  name="$(basename "$framework" .framework)"
  if [ -L "$framework/Versions/Current" ]; then return; fi
  if ! cmp -s "$framework/$name" "$framework/Versions/A/$name" ||
    ! diff -rq "$framework/Versions/A" "$framework/Versions/Current" >/dev/null ||
    ! diff -rq "$framework/Resources" "$framework/Versions/A/Resources" >/dev/null; then
    echo "error: $name.framework is not laid out as expected. Has React Native changed?" >&2
    exit 1
  fi
  local bundle
  for bundle in "$framework"/*.bundle; do
    if [ -e "$bundle" ]; then mv "$bundle" "$framework/Versions/A/Resources/"; fi
  done
  rm -r "$framework/Versions/Current" "$framework/Resources"
  rm "$framework/$name"
  ln -s A "$framework/Versions/Current"
  ln -s Versions/Current/Resources "$framework/Resources"
  ln -s "Versions/Current/$name" "$framework/$name"
}

# After "pod install" and after a debug build, both frameworks are the ones for debugging. The build
# would put those for a release in their place, without the links, so that is done before it.
rn="$root/node_modules/react-native"
version="$(node -p 'require(process.argv[1]).version' "$rn/package.json")"
(
  cd "$pods"
  node "$rn/scripts/replace-rncore-version.js" -c Release -r "$version" -p "$pods"
  node "$rn/third-party-podspecs/replace_dependencies_version.js" -c Release -r "$version" -p "$pods"
)

mac=ios-arm64_x86_64-maccatalyst
link_framework "$pods/React-Core-prebuilt/React.xcframework/$mac/React.framework"
link_framework "$pods/ReactNativeDependencies/framework/packages/react-native/ReactNativeDependencies.xcframework/$mac/ReactNativeDependencies.framework"

# When only the JavaScript changed, Xcode puts the new bundle into the app it built before and
# leaves the old signature on it, which is then no good. Without an old app it signs again.
app="$derived/Build/Products/Release-maccatalyst/Tandem.app"
rm -rf "$app"

# iOS 26.0 stands for macOS 26, whose way of making a menu bar the app uses. The iOS app keeps
# its own oldest version.
#
# The hardened runtime loads only frameworks of the app's own team, and a signature that names
# nobody has no team: the app would end at once. One from Apple's program needs it switched on.
#
# Xcode would add the right to be debugged. The paths of this machine would stand in the asserts
# of the native code, and in the JavaScript if its source map were not a file of its own.
xcodebuild -workspace "$root/ios/CO3.xcworkspace" -scheme CO3 -configuration Release \
  -destination 'platform=macOS,variant=Mac Catalyst' -derivedDataPath "$derived" \
  ARCHS=arm64 COMPILER_INDEX_STORE_ENABLE=NO IPHONEOS_DEPLOYMENT_TARGET=26.0 \
  CODE_SIGN_IDENTITY="$identity" CODE_SIGN_STYLE=Manual DEVELOPMENT_TEAM= \
  ENABLE_HARDENED_RUNTIME=NO CODE_SIGN_INJECT_BASE_ENTITLEMENTS=NO \
  OTHER_CFLAGS="\$(inherited) -ffile-prefix-map=$root/=" \
  OTHER_SWIFT_FLAGS="\$(inherited) -file-prefix-map $root/=" \
  SOURCEMAP_FILE="$derived/main.jsbundle.map" "$@" build
strip -S -x "$app/Contents/MacOS/Tandem"

# In these languages macOS words its own entries in the menu bar. Info.plist does not name them,
# since iOS would go by them too. What is changed has to be signed again.
plutil -replace CFBundleLocalizations -json '["en", "fr", "ja", "ko", "zh-Hans", "zh-Hant"]' "$app/Contents/Info.plist"
codesign --force --sign "$identity" --preserve-metadata=entitlements,flags "$app"
codesign --verify --deep --strict "$app"

# What goes out neither names this machine nor may be debugged.
if ! node "$root/scripts/find-local-paths.js" "$app" "$HOME" "$root" "$derived"; then
  echo "error: the app holds paths of this machine" >&2
  exit 1
fi
rights="$(codesign --display --entitlements - --xml "$app" 2>/dev/null)"
if [[ "$rights" == *get-task-allow* ]]; then
  echo "error: the app may be debugged" >&2
  exit 1
fi

file="$root/dist/Tandem-$(plutil -extract CFBundleShortVersionString raw "$app/Contents/Info.plist")-mac.zip"
mkdir -p "$root/dist"
rm -f "$file"
# Under its own name only when it is whole.
ditto -c -k --norsrc --noextattr --keepParent "$app" "$file.part"
mv "$file.part" "$file"
echo "$app"
echo "$file"

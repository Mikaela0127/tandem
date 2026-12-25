#!/bin/bash
# Builds Tandem for the Mac from the iOS target (Mac Catalyst), signed to run on this Mac only.
#
#   npm ci && (cd ios && pod install)     once, as for iOS
#   scripts/build-mac-app.sh              prints where the app is
#
# DERIVED_DATA  where Xcode builds (default: ios/build/mac)
# Anything after the script's name goes to xcodebuild, a signing identity for example.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
derived="${DERIVED_DATA:-$root/ios/build/mac}"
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

mac=ios-arm64_x86_64-maccatalyst
link_framework "$pods/React-Core-prebuilt/React.xcframework/$mac/React.framework"
link_framework "$pods/ReactNativeDependencies/framework/packages/react-native/ReactNativeDependencies.xcframework/$mac/ReactNativeDependencies.framework"

# When only the JavaScript changed, Xcode puts the new bundle into the app it built before and
# leaves the old signature on it, which is then no good. Without an old app it signs again.
app="$derived/Build/Products/Release-maccatalyst/CO3.app"
rm -rf "$app"

# Xcode works out the oldest macOS from the oldest iOS. It has no counterpart for iOS 15.1 and
# then takes macOS 10.15, which it does not build for. 15.2 is macOS 12.1.
#
# The hardened runtime loads only frameworks of the app's own team, and a signature for this
# Mac has no team: the app would end at once. A signature for others needs it switched on.
xcodebuild -workspace "$root/ios/CO3.xcworkspace" -scheme CO3 -configuration Release \
  -destination 'platform=macOS,variant=Mac Catalyst' -derivedDataPath "$derived" \
  ONLY_ACTIVE_ARCH=YES COMPILER_INDEX_STORE_ENABLE=NO IPHONEOS_DEPLOYMENT_TARGET=15.2 \
  CODE_SIGN_IDENTITY=- CODE_SIGN_STYLE=Manual DEVELOPMENT_TEAM= ENABLE_HARDENED_RUNTIME=NO "$@" build

codesign --verify --deep --strict "$app"
echo "$app"

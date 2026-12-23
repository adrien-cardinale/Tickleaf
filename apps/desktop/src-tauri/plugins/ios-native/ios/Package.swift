// swift-tools-version:5.5

import PackageDescription

let package = Package(
  name: "tauri-plugin-ios-native",
  platforms: [
    .macOS(.v10_15),
    .iOS(.v15),
  ],
  products: [
    .library(name: "tauri-plugin-ios-native", type: .static, targets: ["tauri-plugin-ios-native"])
  ],
  dependencies: [
    .package(name: "Tauri", path: "../.tauri/tauri-api")
  ],
  targets: [
    .target(
      name: "tauri-plugin-ios-native",
      dependencies: [.byName(name: "Tauri")],
      path: "Sources")
  ]
)

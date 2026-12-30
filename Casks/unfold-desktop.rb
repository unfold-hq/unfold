cask "unfold-desktop" do
  version "0.1.0"
  sha256 "3fe34d02921fd53f28fd96872ecac676a979778b46e5a9a7b55cd4ae9a0f64c8"

  url "https://unfoldhq.dev/desktop/download/Unfold-Desktop-#{version}-mac-arm64.zip"
  name "Unfold Desktop"
  desc "Desktop app to run coding agents next to each other"
  homepage "https://unfoldhq.dev/desktop"

  livecheck do
    url "https://unfoldhq.dev/desktop/download/release.json"
    strategy :json do |json|
      json["version"]
    end
  end

  depends_on arch: :arm64
  depends_on :macos

  app "Unfold.app"

  zap trash: [
    "~/Library/Application Support/unfold-desktop",
    "~/Library/Logs/unfold-desktop",
    "~/Library/Preferences/dev.unfoldhq.desk.plist",
    "~/Library/Saved Application State/dev.unfoldhq.desk.savedState",
  ]
end

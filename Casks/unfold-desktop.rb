cask "unfold-desktop" do
  version "0.4.1"
  sha256 "8a1ec0b6412c4f30ab9b9f6cac4d8f119507ee6a2d4e09e4226658c9e03e056e"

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

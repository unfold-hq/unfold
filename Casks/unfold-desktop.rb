cask "unfold-desktop" do
  version "0.5.0"
  sha256 "c0c391546902ed675348bf88b34f10a4745b4ba07b3fad111c18aff56e5dcdb3"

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

cask "unfold-desktop" do
  version "1.4.327,3"
  sha256 "6a9838f5875918eb1214cc99bd10500dbd06a9631e941272b3492472ba85a27e"

  url "https://unfoldhq.dev/desktop/download/Unfold-Desktop-#{version.csv.first}-#{version.csv.second}-mac-arm64.dmg"
  name "Unfold Desktop"
  desc "Desktop app to run coding agents next to each other"
  homepage "https://unfoldhq.dev/desktop"

  livecheck do
    url "https://unfoldhq.dev/desktop/download/release.json"
    strategy :json do |json|
      "#{json["version"]},#{json["build"]}"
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

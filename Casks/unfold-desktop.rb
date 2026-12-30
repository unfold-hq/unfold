cask "unfold-desktop" do
  version "1.4.327,2"
  sha256 "0b2f4f797e8b7aae0f550d54aaf01b6010d4ed28eeb5f2263dfe61bf1f485450"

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

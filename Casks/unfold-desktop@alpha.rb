cask "unfold-desktop@alpha" do
  version "0.2.0-alpha.4"
  sha256 "c60a1bc02ea40f8288260d8ebdfe843273f678eb8224cbc21c1373546686cd70"

  url "https://github.com/unfold-hq/unfold-client/releases/download/v#{version}/Unfold-Desktop-#{version}-mac-arm64.zip"
  name "Unfold Desktop Alpha"
  desc "Prerelease desktop client for running coding agents"
  homepage "https://github.com/unfold-hq/unfold-client"

  livecheck do
    skip "Only install alpha builds verified against the release checksums"
  end

  conflicts_with cask: "unfold-desktop"
  depends_on arch: :arm64
  depends_on :macos

  app "Unfold.app"

  caveats <<~EOS
    This alpha shares the stable app's profile. Back it up before switching.
    Use Homebrew to update the alpha.
  EOS
end

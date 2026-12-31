cask "unfold-desktop@alpha" do
  version "0.1.0-alpha.1"
  sha256 "1b8e5386b1313d780cc2704d6c084e92b4a865e91c70dfb7fe00c0a0204ab89f"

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
    Ignore the in-app offer for 0.5.0. Use Homebrew to update the alpha.
  EOS
end

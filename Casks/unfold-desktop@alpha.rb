cask "unfold-desktop@alpha" do
  version "0.2.0-alpha.2"
  sha256 "6733f164f81aaeef76bb11f203e8dbb9c9ce8a0dd42d0a945805c9176ca4b6b8"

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

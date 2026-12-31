cask "unfold-desktop@alpha" do
  version "0.1.0-alpha.11"
  sha256 "710f9ed56ba0b5ea077345e8510963afdbb058e8e089bb24ac740096c6f5598c"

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

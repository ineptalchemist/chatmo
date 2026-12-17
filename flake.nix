{
  description = "yapchat development environment";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.05";
    flake-utils.url = "github:numtide/flake-utils";
  };

  outputs = { self, nixpkgs, flake-utils }:
    flake-utils.lib.eachSystem [ "x86_64-linux" "aarch64-linux" ] (system:
      let
        pkgs = import nixpkgs { inherit system; };
      in
      {
        devShells.default = pkgs.mkShell {
          packages = with pkgs; [
            nodejs_24
            pnpm
            mkcert
            iproute2
            chromium
            # node-gyp builds better-sqlite3's native binding on install.
            python3
            gcc
            gnumake
          ];

          shellHook = ''
            export CHROMIUM_BIN="${pkgs.chromium}/bin/chromium"
            export PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS="true"
            export YAPCHAT_DEV_CERT_DIR="''${YAPCHAT_DEV_CERT_DIR:-$HOME/.local/share/yapchat-dev-cert}"
            export YAPCHAT_DEV_CA="''${YAPCHAT_DEV_CA:-$HOME/.local/share/mkcert/rootCA.pem}"
          '';
        };
      });
}

#!/usr/bin/env bash
# Deploys claus_router to a Stellar network. No secret is written anywhere:
# the admin key lives in the stellar CLI's own keystore (~/.config/stellar),
# never in this repository.
#
#   scripts/stellar/deploy.sh            # testnet
#   NETWORK=mainnet scripts/stellar/deploy.sh
set -euo pipefail

NETWORK="${NETWORK:-testnet}"
ADMIN="${ADMIN:-claus-admin}"
case "$NETWORK" in
  testnet)
    USDC_ISSUER="${STELLAR_USDC_ISSUER:-GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5}"
    USDC_SAC="${STELLAR_USDC_SAC:-CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA}" ;;
  mainnet)
    USDC_ISSUER="${STELLAR_USDC_ISSUER:-GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN}"
    USDC_SAC="${STELLAR_USDC_SAC:-CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75}" ;;
  *) echo "NETWORK must be testnet or mainnet" >&2; exit 1 ;;
esac

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT/contracts"

if ! stellar keys address "$ADMIN" >/dev/null 2>&1; then
  if [ "$NETWORK" = testnet ]; then
    stellar keys generate "$ADMIN" --network testnet --fund
  else
    echo "No key named $ADMIN. Add one with: stellar keys add $ADMIN" >&2; exit 1
  fi
fi
ADMIN_ADDRESS="$(stellar keys address "$ADMIN")"

# The SAC must be the one this issuer's USDC actually has.
DERIVED="$(stellar contract id asset --network "$NETWORK" --asset "USDC:$USDC_ISSUER")"
if [ "$DERIVED" != "$USDC_SAC" ]; then
  echo "USDC SAC mismatch: issuer gives $DERIVED, config says $USDC_SAC" >&2; exit 1
fi

stellar contract build
ID="$(stellar contract deploy \
  --wasm target/wasm32v1-none/release/claus_router.wasm \
  --source-account "$ADMIN" --network "$NETWORK" --alias claus_router \
  -- --admin "$ADMIN_ADDRESS" --token "$USDC_SAC")"

echo
echo "claus_router on $NETWORK: $ID"
echo "admin:  $ADMIN_ADDRESS"
echo "token:  $USDC_SAC"
echo "https://stellar.expert/explorer/$NETWORK/contract/$ID"
echo
echo "Put CLAUS_ROUTER_CONTRACT_ID=$ID in web/.env.local and record it in README.md / docs/HACKATHON.md."

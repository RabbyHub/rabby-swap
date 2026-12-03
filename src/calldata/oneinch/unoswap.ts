import { defaultAbiCoder } from "@ethersproject/abi";
import type { Result } from "@ethersproject/abi";
import BigNumber from "bignumber.js";
import { isAddress, keccak256, toChecksumAddress } from "web3-utils";
import { getChainById } from "../../chain";
import { WrapTokenAddressMap } from "../../list";
import { isSameAddress, normalizeEeeeToken, NULL_ADDRESS } from "../../utils";
import type {
  DecodeCalldataOptions,
  DecodeCalldataResult,
  TxWithChainId,
} from "../types";
import {
  computeCreate2PoolAddress,
  deriveV2PoolOutput,
  getChainCandidateTokens,
} from "../v2Pools";
import { ETH_SENTINEL, getCurveOutput } from "./curve";
import { CURVE_POOLS, V3_FACTORY_CONFIGS } from "./config";

const addressOf = (value: Result[number]) =>
  toChecksumAddress(
    `0x${value.mask(160).toHexString().slice(2).padStart(40, "0")}`
  );

const getPoolOutput = (
  input: string,
  dex: Result[number],
  candidates: readonly string[],
  chainId: number,
  onNullReason?: (detail: string) => void
): string | undefined => {
  // Router V6 ProtocolLib stores protocol in bits 253..255 and direction in bit 247.
  // https://etherscan.io/address/0x111111125421ca6dc452d289314280a0f8842a65#code
  const protocol = dex.shr(253).toNumber();
  const pool = addressOf(dex);
  if (protocol === 2) {
    const output = getCurveOutput(input, pool, dex, chainId);
    if (!output) {
      onNullReason?.(
        CURVE_POOLS[chainId]?.[pool.toLowerCase()]
          ? "oneinch_curve_unsupported_flags"
          : "oneinch_curve_unknown_pool"
      );
    }
    return output;
  }
  if (protocol > 2) {
    onNullReason?.("oneinch_unsupported_protocol");
    return undefined;
  }
  const zeroForOne = dex.shr(247).and(1).eq(1);
  if (protocol === 0) {
    const output = deriveV2PoolOutput({
      chainId,
      input,
      pool,
      zeroForOne,
      candidates,
    });
    if (!output) onNullReason?.("oneinch_v2_pool_unmatched");
    return output;
  }
  const v3Configs = V3_FACTORY_CONFIGS[chainId];
  if (!v3Configs?.length) {
    onNullReason?.("oneinch_missing_v3_factory");
    return undefined;
  }
  for (const output of candidates) {
    if (isSameAddress(input, output)) continue;
    const [token0, token1] = [input.toLowerCase(), output.toLowerCase()].sort();
    if (zeroForOne !== isSameAddress(input, token0)) continue;
    const saltByFee = new Map<number, string>();
    for (const { deployer, initCodeHash, fees } of v3Configs) {
      for (const fee of fees) {
        let salt = saltByFee.get(fee);
        if (!salt) {
          salt = keccak256(
            defaultAbiCoder.encode(
              ["address", "address", "uint24"],
              [token0, token1, fee]
            )
          );
          saltByFee.set(fee, salt);
        }
        if (
          isSameAddress(
            computeCreate2PoolAddress(deployer, salt, initCodeHash),
            pool
          )
        ) {
          return output;
        }
      }
    }
  }
  onNullReason?.("oneinch_v3_pool_unmatched");
  return undefined;
};

export const decodeUnoswap = (
  args: Result,
  tx: TxWithChainId,
  options?: DecodeCalldataOptions
): DecodeCalldataResult | null => {
  const onNullReason = options?.onNullReason;
  const chain = getChainById(tx.chainId);
  const nativeInput = args.token === undefined;
  const value = new BigNumber(tx.value);
  const amount = nativeInput ? value : new BigNumber(args.amount.toString());
  if (
    !chain ||
    !isAddress(tx.from) ||
    isSameAddress(tx.from, NULL_ADDRESS) ||
    !amount.isInteger() ||
    !amount.gt(0) ||
    (!nativeInput && !value.isZero()) ||
    args.minReturn.isZero()
  ) {
    onNullReason?.("oneinch_invalid_params");
    return null;
  }
  const wrapped =
    WrapTokenAddressMap[chain.enum as keyof typeof WrapTokenAddressMap];
  if (!wrapped) {
    onNullReason?.("oneinch_missing_wrapped_token");
    return null;
  }
  const skipsWrap = nativeInput && !args.dex.shr(251).and(1).isZero();
  // Only Curve can consume unwrapped msg.value; its coin and ETH flags are checked below.
  if (skipsWrap && !args.dex.shr(253).eq(2)) {
    onNullReason?.("oneinch_unsupported_skip_wrap");
    return null;
  }
  const input = nativeInput
    ? skipsWrap
      ? ETH_SENTINEL
      : wrapped
    : addressOf(args.token);
  if (isSameAddress(input, NULL_ADDRESS)) {
    onNullReason?.("oneinch_invalid_params");
    return null;
  }
  // Only verified V2/V3 factories and Curve pools can match; extra candidate tokens
  // (such as quote.toToken) still require an exact CREATE2 pool address match.
  const candidates = getChainCandidateTokens(
    tx.chainId,
    options?.candidateTokens
  );
  const dexes = [args.dex, args.dex2, args.dex3].filter(
    (dex) => dex !== undefined
  );
  let output = input;
  for (const dex of dexes) {
    const next = getPoolOutput(
      output,
      dex,
      candidates,
      tx.chainId,
      onNullReason
    );
    if (!next) return null;
    output = next;
  }
  const unwrap = !dexes[dexes.length - 1].shr(252).and(1).isZero();
  if (unwrap && !isSameAddress(output, wrapped)) {
    onNullReason?.("oneinch_invalid_unwrap");
    return null;
  }
  const normalizedOutput = normalizeEeeeToken(output, chain.nativeTokenAddress);
  return {
    fromToken: nativeInput ? chain.nativeTokenAddress : input,
    fromTokenAmount: amount.toFixed(0),
    toToken:
      unwrap || isSameAddress(normalizedOutput, chain.nativeTokenAddress)
        ? chain.nativeTokenAddress
        : toChecksumAddress(output),
    minReceiveToTokenAmount: args.minReturn.toString(),
    toTokenReceiver: tx.from,
  };
};

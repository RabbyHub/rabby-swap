import { isAddress, soliditySha3Raw } from "web3-utils";
import { getChainById } from "../chain";
import { WrapTokenAddressMap } from "../list";
import {
  NATIVE_AND_DERIVATIVE_TOKEN_POOL,
  STABLE_TOKEN_POOL,
} from "../tokenPools";
import { isSameAddress, NULL_ADDRESS } from "../utils";
import {
  CURVE_POOLS,
  EXTRA_CANDIDATE_TOKENS,
  EXTRA_V2_FACTORIES,
} from "./oneinch/config";
import { ETH_SENTINEL } from "./oneinch/curve";
import { getV2InputPair } from "./uni/universalRouter/v2";

export const computeCreate2PoolAddress = (
  deployer: string,
  salt: string,
  codeHash: string
) => {
  const hash = soliditySha3Raw(
    { type: "bytes1", value: "0xff" },
    { type: "address", value: deployer },
    { type: "bytes32", value: salt },
    { type: "bytes32", value: codeHash }
  );
  return `0x${hash.slice(-40)}`;
};

/**
 * 构造某条链的 CREATE2 池反算候选币列表。
 * extraTokens（如本次报价目标币）排在前面优先匹配，且只作为可信工厂哈希比对的候选。
 */
export const getChainCandidateTokens = (
  chainId: number,
  extraTokens?: readonly string[]
): string[] => {
  const chain = getChainById(chainId);
  const wrapped = chain
    ? WrapTokenAddressMap[chain.enum as keyof typeof WrapTokenAddressMap]
    : undefined;
  const raw: string[] = [
    ...(extraTokens || []),
    ...(EXTRA_CANDIDATE_TOKENS[chainId] || []),
    ...(chain
      ? [...STABLE_TOKEN_POOL, ...NATIVE_AND_DERIVATIVE_TOKEN_POOL]
          .filter((token) => token.chain === chain.serverId)
          .map((token) => token.id)
      : []),
    ...Object.values(CURVE_POOLS[chainId] || {}).flatMap(({ coins }) => coins),
    ...(wrapped ? [wrapped] : []),
  ];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const token of raw) {
    if (
      typeof token !== "string" ||
      !isAddress(token) ||
      isSameAddress(token, NULL_ADDRESS) ||
      isSameAddress(token, ETH_SENTINEL)
    ) {
      continue;
    }
    const lower = token.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    result.push(lower);
  }
  return result;
};

/**
 * 通过链上已验证的 V2 工厂（Uniswap V2 + EXTRA_V2_FACTORIES）和方向位反算目标币。
 */
export const deriveV2PoolOutput = ({
  chainId,
  input,
  pool,
  zeroForOne,
  candidates,
}: {
  chainId: number;
  input: string;
  pool: string;
  zeroForOne: boolean;
  candidates: readonly string[];
}): string | undefined => {
  const extraFactories = EXTRA_V2_FACTORIES[chainId] || [];
  for (const output of candidates) {
    if (isSameAddress(input, output)) continue;
    const [token0, token1] = [input.toLowerCase(), output.toLowerCase()].sort();
    if (zeroForOne !== isSameAddress(input, token0)) continue;
    if (isSameAddress(getV2InputPair(chainId, [input, output]) || "", pool)) {
      return output;
    }
    if (!extraFactories.length) continue;
    const salt = soliditySha3Raw(
      { type: "address", value: token0 },
      { type: "address", value: token1 }
    );
    for (const [factory, codeHash] of extraFactories) {
      if (
        isSameAddress(computeCreate2PoolAddress(factory, salt, codeHash), pool)
      ) {
        return output;
      }
    }
  }
  return undefined;
};

import BigNumber from "bignumber.js";
import { ARC_CHAIN_ID, DEX_ENUM } from "../consts";
import { getNativeTokenAddress } from "../chain";
import { decodeInputFee } from "../calldata/magpie";
import type { DecodeCalldataResult, TxWithChainId } from "../calldata/types";
import type { QuoteResult } from "../quote";
import { decodeSwapCalldata } from "./decode";
import { getComparableNativeInputAmount, isSameAddress } from "../utils";

/** 解码出的 minReceive 相对「报价 × (1-滑点)」允许的向下偏差。 */
export const CALLDATA_MIN_RECEIVE_TOLERANCE = 0.05;

/** 比对失败的稳定原因码。不含地址、金额或 calldata。 */
export type SwapCalldataMismatch =
  | "missing_dex"
  | "missing_tx"
  | "missing_quote"
  | "not_decoded"
  | "fee_adjustment"
  | "from_token"
  | "from_amount"
  | "to_token"
  | "min_receive";

export type SwapMinReceiveShortfallBucket =
  | "zero_or_negative_min_receive"
  | "invalid_quote_minimum"
  | "5_to_10_pct"
  | "10_to_20_pct"
  | "20_to_50_pct"
  | "over_50_pct";

export type SwapSlippageBucket =
  | "lt_0_5_pct"
  | "0_5_to_1_pct"
  | "1_to_3_pct"
  | "3_to_5_pct"
  | "5_to_10_pct"
  | "over_10_pct"
  | "invalid";

/** min_receive 失败时的无敏分桶诊断，不含具体金额或地址。 */
export type SwapMinReceiveDiagnostic = {
  shortfallBucket: SwapMinReceiveShortfallBucket;
  slippageBucket: SwapSlippageBucket;
};

/** 最低到账须为有限正数。更高的下限通过，偏低时允许向下取整或 5% 容差。 */
const minReceiveMatches = (
  minReceive: BigNumber,
  minimum: BigNumber
) =>
  minReceive.isFinite() &&
  minimum.isFinite() &&
  minReceive.gt(0) &&
  minimum.gt(0) &&
  (minReceive.gte(minimum.integerValue(BigNumber.ROUND_FLOOR)) ||
    minimum.minus(minReceive).div(minimum).lte(CALLDATA_MIN_RECEIVE_TOLERANCE));

const classifySlippageBucket = (
  slippageRatio: string | number
): SwapSlippageBucket => {
  const ratio = new BigNumber(slippageRatio);
  if (!ratio.isFinite() || ratio.lt(0)) return "invalid";
  if (ratio.lt(0.005)) return "lt_0_5_pct";
  if (ratio.lte(0.01)) return "0_5_to_1_pct";
  if (ratio.lte(0.03)) return "1_to_3_pct";
  if (ratio.lte(0.05)) return "3_to_5_pct";
  if (ratio.lte(0.1)) return "5_to_10_pct";
  return "over_10_pct";
};

/** 当 min_receive 未通过校验时返回分桶诊断；校验通过返回 undefined。 */
export const getMinReceiveDiagnostic = (
  decoded: Pick<DecodeCalldataResult, "minReceiveToTokenAmount">,
  quote: Pick<QuoteResult, "toTokenAmount">,
  slippageRatio: string | number
): SwapMinReceiveDiagnostic | undefined => {
  const minReceive = new BigNumber(decoded.minReceiveToTokenAmount);
  const minimum = new BigNumber(quote.toTokenAmount).times(
    new BigNumber(1).minus(slippageRatio)
  );
  if (minReceiveMatches(minReceive, minimum)) return undefined;
  const slippageBucket = classifySlippageBucket(slippageRatio);
  if (!minReceive.isFinite() || minReceive.lte(0)) {
    return {
      shortfallBucket: "zero_or_negative_min_receive",
      slippageBucket,
    };
  }
  if (!minimum.isFinite() || minimum.lte(0)) {
    return {
      shortfallBucket: "invalid_quote_minimum",
      slippageBucket,
    };
  }
  const shortfall = minimum.minus(minReceive).div(minimum);
  let shortfallBucket: SwapMinReceiveShortfallBucket;
  if (shortfall.lte(0.1)) {
    shortfallBucket = "5_to_10_pct";
  } else if (shortfall.lte(0.2)) {
    shortfallBucket = "10_to_20_pct";
  } else if (shortfall.lte(0.5)) {
    shortfallBucket = "20_to_50_pct";
  } else {
    shortfallBucket = "over_50_pct";
  }
  return { shortfallBucket, slippageBucket };
};

const mismatchReasons = (
  decoded: DecodeCalldataResult,
  quote: QuoteResult,
  slippageRatio: string | number
): SwapCalldataMismatch[] => {
  const minimum = new BigNumber(quote.toTokenAmount).times(
    new BigNumber(1).minus(slippageRatio)
  );
  const reasons: SwapCalldataMismatch[] = [];
  if (!isSameAddress(decoded.fromToken, quote.fromToken)) {
    reasons.push("from_token");
  }
  if (decoded.fromTokenAmount !== quote.fromTokenAmount) {
    reasons.push("from_amount");
  }
  if (!isSameAddress(decoded.toToken, quote.toToken)) {
    reasons.push("to_token");
  }
  if (!minReceiveMatches(new BigNumber(decoded.minReceiveToTokenAmount), minimum)) {
    reasons.push("min_receive");
  }
  return reasons;
};

/** token、支付数量、最低到手比对；收款地址由 receiver 模块校验。 */
export const matchDecodedCalldata = (
  decoded: DecodeCalldataResult,
  quote: QuoteResult,
  slippageRatio: string | number,
  // 保留旧调用签名；最低到账已统一要求为正数。
  _requirePositiveMinimum?: boolean
) => {
  return mismatchReasons(decoded, quote, slippageRatio).length === 0;
};

export type VerifyCalldataParams = {
  data: QuoteResult | null;
  dexId: DEX_ENUM | null;
  /** 已换算成小数的滑点，如 1% → 0.01。 */
  slippage: string | number;
  tx?: TxWithChainId;
  decoded?: DecodeCalldataResult | null;
};

/** 其他 DEX 沿用的跳过策略；Uni/Magpie 必须完成字段校验。 */
export const shouldSkipCalldataMatch = (
  slippage: string | number,
  decoded: DecodeCalldataResult | null,
  data: QuoteResult | null,
  tx?: TxWithChainId
) => !slippage || !decoded || !data || !tx;

/** 失败原因只含稳定码，供上报使用。通过时返回空数组。 */
export const calldataMismatchReasons = (
  p: VerifyCalldataParams
): SwapCalldataMismatch[] => {
  if (!p.dexId) return ["missing_dex"];
  if (!p.tx) return ["missing_tx"];
  if (!p.data) return ["missing_quote"];
  // Wrap 由 SDK 本地构造，沿用独立流程；普通 DEX 必须成功解析后才能校验。
  if (p.dexId === DEX_ENUM.WRAPTOKEN) return [];
  const decoded =
    p.decoded !== undefined
      ? p.decoded
      : decodeSwapCalldata(
          p.dexId,
          p.tx,
          p.data.toToken ? { candidateTokens: [p.data.toToken] } : undefined
        );
  if (!decoded) return ["not_decoded"];
  if (p.dexId === DEX_ENUM.UNI || p.dexId === DEX_ENUM.MAGPIE) {
    let requestedAmount = p.data.fromTokenAmount;
    let inputAmount = decoded.fromTokenAmount;
    try {
      if (p.dexId === DEX_ENUM.MAGPIE) {
        // Encoded input-asset fees are transferred separately from amountIn.
        inputAmount = new BigNumber(inputAmount)
          .plus(decodeInputFee(p.tx, decoded))
          .toFixed(0);
      } else {
        requestedAmount = getComparableNativeInputAmount(
          requestedAmount,
          decoded,
          p.tx.chainId,
          getNativeTokenAddress(p.tx.chainId)
        );
      }
    } catch {
      return ["fee_adjustment"];
    }
    return mismatchReasons(
      { ...decoded, fromTokenAmount: inputAmount },
      { ...p.data, fromTokenAmount: requestedAmount },
      p.slippage
    );
  }
  if (shouldSkipCalldataMatch(p.slippage, decoded, p.data, p.tx)) return [];
  if (p.dexId === DEX_ENUM.ONEINCH && p.tx.chainId === ARC_CHAIN_ID) {
    const requestedAmount = getComparableNativeInputAmount(
      p.data.fromTokenAmount,
      decoded,
      p.tx.chainId,
      getNativeTokenAddress(p.tx.chainId)
    );
    return mismatchReasons(
      decoded,
      { ...p.data, fromTokenAmount: requestedAmount },
      p.slippage
    );
  }
  return mismatchReasons(decoded, p.data, p.slippage);
};

export const verifyCalldata = (p: VerifyCalldataParams) =>
  calldataMismatchReasons(p).length === 0;

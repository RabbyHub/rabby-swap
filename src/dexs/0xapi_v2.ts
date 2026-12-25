/**
 * 解析 AllowanceHolder.exec → Settler.execute，不支持独立 execute。
 * 支付币和数量取自 exec；输出约束取自 slippage，空值时读取支持的末尾 action。
 * 原生币标记：输入为零地址，输出为 0xEeee…。
 * 仅支持 operator == target 且附带原生币数量匹配的路线；内层合约身份仍需校验。
 * 接口：https://github.com/0xProject/0x-settler/blob/master/src/allowanceholder/IAllowanceHolder.sol
 * https://github.com/0xProject/0x-settler/blob/master/src/interfaces/ISettlerTakerSubmitted.sol
 */
import { CHAINS_ENUM, KnownChainEnum } from "../chains";
import { Interface } from "@ethersproject/abi";
import type { Result } from "@ethersproject/abi";
import BigNumber from "bignumber.js";
import { getChainById } from "../chain";
import type {
  TxWithChainId,
  DecodeCalldataOptions,
  DecodeCalldataResult,
} from "../calldata/types";
import {
  deriveV2PoolOutput,
  getChainCandidateTokens,
} from "../calldata/v2Pools";
import {
  generateGetQuote,
  isSameAddress,
  NULL_ADDRESS,
  normalizeEeeeToken,
  normalizeZeroAddressToken,
} from "../utils";
import { isAddress } from "web3-utils";
import { ZeroXABIV2 } from "../abi";
import { DEX_ENUM } from "../consts";
import { FEW_ROUTER_CONFIG, ZEROX_V2_POOLS } from "./0xapi_v2.config";

export const SUPPORT_CHAINS: KnownChainEnum[] = [
  CHAINS_ENUM.ETH,
  CHAINS_ENUM.POLYGON,
  CHAINS_ENUM.ARBITRUM,
  CHAINS_ENUM.BASE,
  CHAINS_ENUM.OP,
  CHAINS_ENUM.BSC,
  CHAINS_ENUM.AVAX,
  CHAINS_ENUM.BERA,
  CHAINS_ENUM.UNI,
  CHAINS_ENUM.SCRL,
  CHAINS_ENUM.PLASMA,
  CHAINS_ENUM.MONAD,
  CHAINS_ENUM.HYPER,
  CHAINS_ENUM.HOOD,
  CHAINS_ENUM.ARC,
  CHAINS_ENUM.INK,
  CHAINS_ENUM.LINEA,
  CHAINS_ENUM.MANTLE,
  CHAINS_ENUM.SONIC,
  CHAINS_ENUM.ELYSIUM,
  CHAINS_ENUM.XLAYER,
];

export const getQuote = generateGetQuote({
  SUPPORT_CHAINS,
  id: "matcha_v2",
  dex: DEX_ENUM.ZEROXAPIV2,
});

const terminalSwapInterface = new Interface([
  "function UNISWAPV3(address recipient,uint256 ppm,bytes path,uint256 amountOutMin)",
  "function UNISWAPV2(address recipient,address sellToken,uint256 ppm,address pool,uint24 swapInfo,uint256 amountOutMin)",
  "function BEBOP(address recipient,address sellToken,(uint256 expiry,address maker_address,uint256 maker_nonce,address maker_token,uint256 taker_amount,uint256 maker_amount,uint256 event_id_and_flags) order,(bytes signatureBytes,uint256 flags) makerSignature,uint256 amountOutMin)",
  "function BASIC(address sellToken,uint256 ppm,address pool,uint256 offset,bytes data)",
]);
const fewRouterInterface = new Interface([
  "function swapExactTokensForTokens(uint256 amountIn,uint256 amountOutMin,address[] path,address to,uint256 deadline)",
]);

const extractSelector = (data: unknown): string | undefined =>
  typeof data === "string" && /^0x[0-9a-f]{8}/i.test(data)
    ? data.slice(0, 10).toLowerCase()
    : undefined;

const decodeTerminalSwap = (
  actions: string[],
  nativeTokenAddress: string,
  chainId: number,
  options?: DecodeCalldataOptions
) => {
  const onNullReason = options?.onNullReason;
  if (!actions.length) {
    onNullReason?.("zerox_empty_actions");
    return null;
  }
  const lastAction = actions[actions.length - 1];
  let swap;
  try {
    swap = terminalSwapInterface.parseTransaction({
      data: lastAction,
    });
  } catch {
    const actionSelector = extractSelector(lastAction);
    onNullReason?.(
      actionSelector
        ? `zerox_unsupported_action:${actionSelector}`
        : "zerox_unsupported_action"
    );
    return null;
  }
  let { recipient, amountOutMin } = swap.args;
  const { ppm } = swap.args;
  // V2 的 ppm=0 表示上一跳已直接向池子付款。
  if (ppm && (ppm.gt(1000000) || (ppm.isZero() && swap.name !== "UNISWAPV2"))) {
    onNullReason?.("zerox_invalid_ppm");
    return null;
  }
  let output: string;
  switch (swap.name) {
    case "UNISWAPV3": {
      // Path = input(20) + n * [forkId(1), poolId(3), sqrtLimit(20), output(20)].
      const { path } = swap.args;
      const length = (path.length - 2) / 2;
      if (length < 64 || (length - 20) % 44 !== 0) {
        onNullReason?.("zerox_v3_invalid_path");
        return null;
      }
      output = `0x${path.slice(-40)}`;
      break;
    }
    case "BEBOP": {
      // sellToBebop enforces amountOutMin even for partial fills, then pays recipient.
      // https://github.com/0xProject/0x-settler/blob/master/src/core/Bebop.sol
      const { order } = swap.args;
      // shortcut: ERC20 orders only; native payout flags need separate asset normalization.
      if (!order.event_id_and_flags.shr(248).isZero()) {
        onNullReason?.("zerox_bebop_native_flag");
        return null;
      }
      if (order.taker_amount.isZero()) {
        onNullReason?.("zerox_bebop_zero_taker");
        return null;
      }
      output = order.maker_token;
      break;
    }
    case "UNISWAPV2": {
      const { pool, sellToken, swapInfo } = swap.args;
      if ((swapInfo & 0xfc) !== 0 || swapInfo >> 8 >= 10000) {
        onNullReason?.("zerox_v2_invalid_swap_info");
        return null;
      }
      const zeroForOne = Boolean(swapInfo & 1);
      const tokens = ZEROX_V2_POOLS[chainId]?.[pool.toLowerCase()];
      if (tokens) {
        const inputIndex = zeroForOne ? 0 : 1;
        if (!isSameAddress(sellToken, tokens[inputIndex])) {
          onNullReason?.("zerox_v2_token_mismatch");
          return null;
        }
        output = tokens[1 - inputIndex];
      } else {
        const derived = deriveV2PoolOutput({
          chainId,
          input: sellToken,
          pool,
          zeroForOne,
          candidates: getChainCandidateTokens(
            chainId,
            options?.candidateTokens
          ),
        });
        if (!derived) {
          onNullReason?.("zerox_v2_pool_unmatched");
          return null;
        }
        output = derived;
      }
      break;
    }
    case "BASIC": {
      const { pool, offset, sellToken, data } = swap.args;
      // BASIC overwrites a calldata word; only the amountIn word may change here.
      if (
        chainId !== FEW_ROUTER_CONFIG.chainId ||
        !isSameAddress(pool, FEW_ROUTER_CONFIG.address)
      ) {
        onNullReason?.("zerox_basic_unsupported_pool");
        return null;
      }
      if (!offset.eq(4)) {
        onNullReason?.("zerox_basic_invalid_offset");
        return null;
      }
      let inner;
      try {
        inner = fewRouterInterface.parseTransaction({ data });
      } catch {
        onNullReason?.("zerox_basic_decode_failed");
        return null;
      }
      const { path, to } = inner.args;
      if (
        path.length < 2 ||
        !isSameAddress(
          FEW_ROUTER_CONFIG.tokens[path[0].toLowerCase()] || "",
          sellToken
        )
      ) {
        onNullReason?.("zerox_basic_unmapped_token");
        return null;
      }
      // Few Router unwrapTo pays the underlying token 1:1, not the path's wrapper.
      output = FEW_ROUTER_CONFIG.tokens[path[path.length - 1].toLowerCase()];
      if (!output) {
        onNullReason?.("zerox_basic_unmapped_token");
        return null;
      }
      recipient = to;
      amountOutMin = inner.args.amountOutMin;
      break;
    }
    default:
      onNullReason?.("zerox_unsupported_action");
      return null;
  }
  if (
    amountOutMin.isZero() ||
    !isAddress(recipient) ||
    isSameAddress(recipient, NULL_ADDRESS) ||
    !isAddress(output) ||
    isSameAddress(output, NULL_ADDRESS)
  ) {
    onNullReason?.("zerox_invalid_terminal_output");
    return null;
  }
  return {
    toToken: normalizeEeeeToken(output, nativeTokenAddress),
    minReceiveToTokenAmount: amountOutMin.toString(),
    toTokenReceiver: recipient,
  };
};

const decodeSettlerExecute = (
  data: string,
  nativeTokenAddress: string,
  contractInterface: Interface,
  chainId: number,
  options?: DecodeCalldataOptions
): Pick<
  DecodeCalldataResult,
  "toToken" | "minReceiveToTokenAmount" | "toTokenReceiver"
> | null => {
  const onNullReason = options?.onNullReason;
  let result;
  try {
    result = contractInterface.parseTransaction({ data });
  } catch {
    onNullReason?.("zerox_invalid_settler_execute");
    return null;
  }
  if (result.name !== "execute") {
    onNullReason?.("zerox_invalid_settler_execute");
    return null;
  }

  const { recipient, buyToken, minAmountOut } = result.args.slippage;
  if (!recipient || !buyToken || minAmountOut == null) {
    onNullReason?.("zerox_invalid_slippage");
    return null;
  }

  // Settler skips the final transfer/check when both fields are zero.
  // https://github.com/0xProject/0x-settler/blob/master/src/SettlerBase.sol#L88-L111
  if (isSameAddress(buyToken, NULL_ADDRESS) && minAmountOut.isZero()) {
    return decodeTerminalSwap(
      result.args.actions,
      nativeTokenAddress,
      chainId,
      options
    );
  }
  if (
    isSameAddress(recipient, NULL_ADDRESS) ||
    isSameAddress(buyToken, NULL_ADDRESS)
  ) {
    onNullReason?.("zerox_invalid_slippage");
    return null;
  }

  return {
    toToken: normalizeEeeeToken(buyToken, nativeTokenAddress),
    minReceiveToTokenAmount: minAmountOut.toString(),
    toTokenReceiver: recipient,
  };
};

const decodeAllowanceHolderExec = (
  args: Result,
  nativeTokenAddress: string,
  contractInterface: Interface,
  tx: TxWithChainId,
  options?: DecodeCalldataOptions
): DecodeCalldataResult | null => {
  const onNullReason = options?.onNullReason;
  const { operator, token, amount, target, data } = args;
  if (token == null || amount == null || typeof data !== "string" || !data) {
    onNullReason?.("zerox_invalid_exec_args");
    return null;
  }

  // 扣款与执行须由同一 Settler 完成。
  if (!isSameAddress(operator, target)) {
    onNullReason?.("zerox_operator_target_mismatch");
    return null;
  }

  // 原生币 amount 须匹配 value；ERC20 的 value 须为零。
  const expectedValue = isSameAddress(token, NULL_ADDRESS)
    ? amount.toString()
    : "0";
  if (!new BigNumber(tx.value).eq(expectedValue)) {
    onNullReason?.("zerox_native_value_mismatch");
    return null;
  }

  const output = decodeSettlerExecute(
    data,
    nativeTokenAddress,
    contractInterface,
    tx.chainId,
    options
  );
  if (!output) return null;

  return {
    fromToken: normalizeZeroAddressToken(token, nativeTokenAddress),
    fromTokenAmount: amount.toString(),
    ...output,
  };
};

export const decodeCalldata = (
  tx: TxWithChainId,
  options?: DecodeCalldataOptions
): DecodeCalldataResult | null => {
  const onNullReason = options?.onNullReason;
  const chain = getChainById(tx.chainId);
  if (!chain) {
    onNullReason?.("unknown_chain");
    return null;
  }

  const contractInterface = new Interface(ZeroXABIV2);
  const result = contractInterface.parseTransaction({ data: tx.data });
  switch (result.name) {
    case "exec":
      return decodeAllowanceHolderExec(
        result.args,
        chain.nativeTokenAddress,
        contractInterface,
        tx,
        options
      );
    default:
      onNullReason?.("zerox_unsupported_method");
      return null;
  }
};

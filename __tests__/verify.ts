import { Interface } from "@ethersproject/abi";
import { BigNumber as EthersBigNumber } from "@ethersproject/bignumber";
import { CHAINS, CHAINS_ENUM } from "@debank/common";
import {
  DEX_ENUM,
  DEX_ROUTER_WHITELIST,
  UNI_NATIVE_TO_ADDRESSES,
  WrapTokenAddressMap,
  decodeSwapCalldataWithDiagnostics,
  getMinReceiveDiagnostic,
  getRouter,
  getSpender,
  isSwapWrapToken,
  calldataMismatchReasons,
  matchDecodedCalldata,
  verifyCalldata,
  verifyRouterAndSpender,
  verifySdk,
  isSwapCalldataReceiverAllowed,
} from "../src";
import type { QuoteResult } from "../src/quote";
import type { DecodeCalldataResult } from "../src/calldata/types";

const ETH_NATIVE = CHAINS[CHAINS_ENUM.ETH].nativeTokenAddress;
const WETH = WrapTokenAddressMap[CHAINS_ENUM.ETH];
const USDC = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48";
const ONEINCH_ETH =
  DEX_ROUTER_WHITELIST[DEX_ENUM.ONEINCH][CHAINS_ENUM.ETH];
const USER = "0x1111111111111111111111111111111111111111";
const ATTACKER = "0x2222222222222222222222222222222222222222";
const ZERO = "0x0000000000000000000000000000000000000000";

const decoded: DecodeCalldataResult = {
  fromToken: USDC,
  fromTokenAmount: "1000000",
  toToken: WETH,
  minReceiveToTokenAmount: "990000000000000000",
  toTokenReceiver: ATTACKER,
};

const quote = (over: Partial<QuoteResult> = {}): QuoteResult => ({
  tx: {
    from: ATTACKER,
    to: ONEINCH_ETH,
    data: "0x",
    value: "0",
  },
  fromToken: USDC,
  fromTokenAmount: "1000000",
  toToken: WETH,
  toTokenAmount: "1000000000000000000",
  spender: ONEINCH_ETH,
  ...over,
});

describe("isSwapWrapToken", () => {
  it("detects native ↔ wrapped", () => {
    expect(
      isSwapWrapToken(ETH_NATIVE, WETH, CHAINS_ENUM.ETH, ETH_NATIVE)
    ).toBe(true);
    expect(
      isSwapWrapToken(WETH, ETH_NATIVE, CHAINS_ENUM.ETH, ETH_NATIVE)
    ).toBe(true);
  });

  it("rejects same token or unrelated pair", () => {
    expect(
      isSwapWrapToken(ETH_NATIVE, ETH_NATIVE, CHAINS_ENUM.ETH, ETH_NATIVE)
    ).toBe(false);
    expect(
      isSwapWrapToken(USDC, WETH, CHAINS_ENUM.ETH, ETH_NATIVE)
    ).toBe(false);
  });
});

describe("getRouter / getSpender", () => {
  it("returns whitelist addresses", () => {
    expect(
      getRouter(DEX_ENUM.ONEINCH, CHAINS_ENUM.ETH, USDC, ETH_NATIVE)
    ).toBe(ONEINCH_ETH);
    expect(getSpender(DEX_ENUM.ONEINCH, CHAINS_ENUM.ETH)).toBe(ONEINCH_ETH);
  });

  it("uses Uni native-in router when paying native", () => {
    expect(
      getRouter(DEX_ENUM.UNI, CHAINS_ENUM.ETH, ETH_NATIVE, ETH_NATIVE)
    ).toBe(UNI_NATIVE_TO_ADDRESSES[CHAINS_ENUM.ETH]);
    expect(
      getRouter(DEX_ENUM.UNI, CHAINS_ENUM.ETH, USDC, ETH_NATIVE)
    ).toBe(DEX_ROUTER_WHITELIST[DEX_ENUM.UNI][CHAINS_ENUM.ETH]);
  });

  it("returns empty spender for wrap", () => {
    expect(getSpender(DEX_ENUM.WRAPTOKEN, CHAINS_ENUM.ETH)).toBe("");
  });
});

describe("verifyRouterAndSpender", () => {
  const base = {
    chain: CHAINS_ENUM.ETH,
    dexId: DEX_ENUM.ONEINCH,
    router: ONEINCH_ETH,
    spender: ONEINCH_ETH,
    payTokenId: USDC,
    receiveTokenId: WETH,
    nativeTokenAddress: ETH_NATIVE,
  };

  it.each([
    {
      chain: "INK" as CHAINS_ENUM,
      nativeTokenAddress: "ink",
      dexId: DEX_ENUM.UNI,
      address: "0x0000000085E102724e78eCd2F45DC9cA239Affad",
      wrongAddress: "0x02E5be68D46DAc0B524905bfF209cf47EE6dB2a9",
    },
    {
      chain: CHAINS_ENUM.MANTLE,
      nativeTokenAddress: "mnt",
      dexId: DEX_ENUM.ZEROXAPIV2,
      address: "0x0000000000005E88410CcDFaDe4a5EfaE4b49562",
      wrongAddress: "0x0000000000001fF3684f28c67538d4D072C22734",
    },
  ])("requires the chain-specific $dexId deployment on $chain", (entry) => {
    const params = {
      ...base,
      chain: entry.chain,
      nativeTokenAddress: entry.nativeTokenAddress,
      dexId: entry.dexId,
      router: entry.address,
      spender: entry.address,
    };
    expect(verifyRouterAndSpender(params)).toEqual([true, true]);
    expect(
      verifyRouterAndSpender({
        ...params,
        router: entry.wrongAddress,
        spender: entry.wrongAddress,
      })
    ).toEqual([false, false]);
  });

  it("passes matching whitelist", () => {
    expect(verifyRouterAndSpender(base)).toEqual([true, true]);
  });

  describe.each(["", undefined])("spender = %p", (spender) => {
    it("skips only spender verification for a valid router", () => {
      expect(verifyRouterAndSpender({ ...base, spender })).toEqual([true, true]);
    });

    it.each([USDC, ETH_NATIVE])(
      "rejects a foreign router when paying %s",
      (payTokenId) => {
        expect(
          verifyRouterAndSpender({
            ...base,
            payTokenId,
            receiveTokenId: payTokenId === ETH_NATIVE ? USDC : WETH,
            router: ATTACKER,
            spender,
          })
        ).toEqual([false, true]);
      }
    );
  });

  it("rejects a nonempty foreign spender for ERC20 payment", () => {
    expect(
      verifyRouterAndSpender({ ...base, spender: ATTACKER })
    ).toEqual([true, false]);
  });

  it("fails a foreign router", () => {
    expect(verifyRouterAndSpender({ ...base, router: ATTACKER })).toEqual([
      false,
      true,
    ]);
  });

  it("skips spender for native pay", () => {
    expect(
      verifyRouterAndSpender({
        ...base,
        payTokenId: ETH_NATIVE,
        spender: ATTACKER,
      })
    ).toEqual([true, true]);
  });

  it("passes wrap dex without checking whitelist", () => {
    expect(
      verifyRouterAndSpender({
        ...base,
        dexId: DEX_ENUM.WRAPTOKEN,
        router: ATTACKER,
        spender: ATTACKER,
      })
    ).toEqual([true, true]);
  });
});

describe("isSwapCalldataReceiverAllowed", () => {
  it("allows the current account", () => {
    expect(isSwapCalldataReceiverAllowed(USER, USER)).toBe(true);
    expect(
      isSwapCalldataReceiverAllowed(USER.toUpperCase(), USER.toLowerCase())
    ).toBe(true);
  });

  it("rejects a third-party receiver", () => {
    expect(isSwapCalldataReceiverAllowed(ATTACKER, USER)).toBe(false);
  });

  it("treats the zero address as msg.sender", () => {
    expect(isSwapCalldataReceiverAllowed(ZERO, USER)).toBe(true);
  });

  it("skips when the decoder did not extract a receiver", () => {
    expect(isSwapCalldataReceiverAllowed(undefined, USER)).toBe(true);
    expect(isSwapCalldataReceiverAllowed("", USER)).toBe(true);
  });

  it("fails closed when a receiver is present but userAddress is missing", () => {
    expect(isSwapCalldataReceiverAllowed(ATTACKER, undefined)).toBe(false);
  });
});

describe("matchDecodedCalldata", () => {
  it.each([false, true])(
    "rejects a zero minimum even when the expected minimum rounds to zero (strict=%s)",
    (requirePositiveMinimum) => {
      expect(
        matchDecodedCalldata(
          { ...decoded, minReceiveToTokenAmount: "0" },
          quote({ toTokenAmount: "1" }),
          0.01,
          requirePositiveMinimum
        )
      ).toBe(false);
    }
  );

  it("accepts a positive minimum rounded down to integer units", () => {
    expect(
      matchDecodedCalldata(
        { ...decoded, minReceiveToTokenAmount: "1" },
        quote({ toTokenAmount: "2" }),
        0.01,
        true
      )
    ).toBe(true);
  });

  it("passes when decoded matches quote within 5%", () => {
    expect(matchDecodedCalldata(decoded, quote(), 0.01)).toBe(true);
  });

  it.each<[string, boolean]>([
    ["900000", true], // A stricter minimum than 940000 * (1 - 10%).
    ["846000", true],
    ["803700", true], // Exactly 5% below the expected minimum.
    ["803699", false],
    ["0", false],
    ["-1", false],
    ["NaN", false],
    ["Infinity", false],
  ])("checks the one-sided minimum %s", (minReceive, expected) => {
    expect(
      matchDecodedCalldata(
        { ...decoded, minReceiveToTokenAmount: minReceive },
        quote({ toTokenAmount: "940000" }),
        0.1
      )
    ).toBe(expected);
  });

  it.each(["0", "-1", "NaN", "Infinity"])(
    "rejects an invalid quote amount %s",
    (toTokenAmount) => {
      expect(
        matchDecodedCalldata(decoded, quote({ toTokenAmount }), 0.1)
      ).toBe(false);
    }
  );

  it("fails a redirected token or amount", () => {
    expect(
      matchDecodedCalldata(
        { ...decoded, toToken: ATTACKER },
        quote(),
        0.01
      )
    ).toBe(false);
    expect(
      matchDecodedCalldata(
        { ...decoded, fromTokenAmount: "1" },
        quote(),
        0.01
      )
    ).toBe(false);
  });

  it("does not look at toTokenReceiver", () => {
    expect(
      matchDecodedCalldata(
        { ...decoded, toTokenReceiver: ATTACKER },
        quote(),
        0.01
      )
    ).toBe(true);
  });
});

describe("verifyCalldata", () => {
  it("reports a non-positive quote minimum once", () => {
    expect(
      calldataMismatchReasons({
        dexId: DEX_ENUM.UNI,
        data: quote({ toTokenAmount: "0" }),
        slippage: 0.01,
        tx: { ...quote().tx, chainId: 1 },
        decoded,
      })
    ).toEqual(["min_receive"]);
  });

  it.each([DEX_ENUM.ONEINCH, DEX_ENUM.UNI])(
    "accepts a stricter %s minimum after the quote amount is lowered",
    (dexId) => {
      const params = {
        dexId,
        data: quote({ toTokenAmount: "940000" }),
        slippage: 0.1,
        tx: { ...quote().tx, chainId: 1 },
        decoded: { ...decoded, minReceiveToTokenAmount: "900000" },
      };
      expect(verifyCalldata(params)).toBe(true);
      expect(calldataMismatchReasons(params)).toEqual([]);
    }
  );

  it.each([1, 999999999])(
    "rejects decoded mismatches without looking up chain %s",
    (chainId) => {
      expect(
        verifyCalldata({
          data: quote(),
          dexId: DEX_ENUM.ONEINCH,
          slippage: 0.01,
          tx: { ...quote().tx, chainId },
          decoded: { ...decoded, fromTokenAmount: "1" },
        })
      ).toBe(false);
    }
  );

  it.each([DEX_ENUM.UNI, DEX_ENUM.MAGPIE])(
    "rejects an unresolved %s calldata",
    (dexId) => {
      expect(
        verifyCalldata({
          data: quote(),
          dexId,
          slippage: 0.01,
          tx: { ...quote().tx, chainId: 1 },
        })
      ).toBe(false);
    }
  );

  it("names the mismatched fields without including their values", () => {
    expect(
      calldataMismatchReasons({
        data: quote(),
        dexId: DEX_ENUM.ONEINCH,
        slippage: 0.01,
        tx: { ...quote().tx, chainId: 1 },
        decoded: {
          ...decoded,
          fromToken: ATTACKER,
          fromTokenAmount: "1",
          minReceiveToTokenAmount: "1",
        },
      })
    ).toEqual(["from_token", "from_amount", "min_receive"]);
  });

  it("uses a provided decoded result", () => {
    expect(
      verifyCalldata({
        data: quote(),
        dexId: DEX_ENUM.ONEINCH,
        slippage: 0.01,
        tx: { ...quote().tx, chainId: 1 },
        decoded,
      })
    ).toBe(true);
  });
});

describe("verifySdk", () => {
  it("rejects undecodable calldata even when router and spender match", () => {
    const res = verifySdk({
      chain: CHAINS_ENUM.ETH,
      dexId: DEX_ENUM.ONEINCH,
      slippage: 1,
      data: quote(),
      payTokenId: USDC,
      receiveTokenId: WETH,
      nativeTokenAddress: ETH_NATIVE,
      chainId: 1,
      userAddress: USER,
    });
    expect(res.routerPass).toBe(true);
    expect(res.spenderPass).toBe(true);
    expect(res.callDataPass).toBe(false);
    expect(res.receiverPass).toBe(true);
    expect(res.isSdkDataPass).toBe(false);
    expect(res.decoded).toBeNull();
  });

  it.each([
    ["wrap", ETH_NATIVE, WETH],
    ["unwrap", WETH, ETH_NATIVE],
  ])("treats %s as WRAPTOKEN", (_, payTokenId, receiveTokenId) => {
    const res = verifySdk({
      chain: CHAINS_ENUM.ETH,
      dexId: DEX_ENUM.ONEINCH,
      slippage: 1,
      data: quote({
        tx: { ...quote().tx, to: ATTACKER },
        spender: ATTACKER,
        fromToken: payTokenId,
        toToken: receiveTokenId,
      }),
      payTokenId,
      receiveTokenId,
      nativeTokenAddress: ETH_NATIVE,
      chainId: 1,
      userAddress: USER,
    });
    expect(res.isSdkDataPass).toBe(true);
    expect(res.decoded).toBeNull();
  });

  it("rejects a foreign router even when spender is empty", () => {
    const res = verifySdk({
      chain: CHAINS_ENUM.ETH,
      dexId: DEX_ENUM.ONEINCH,
      slippage: 1,
      data: quote({ tx: { ...quote().tx, to: ATTACKER }, spender: "" }),
      payTokenId: USDC,
      receiveTokenId: WETH,
      nativeTokenAddress: ETH_NATIVE,
      chainId: 1,
      userAddress: USER,
    });
    expect(res.routerPass).toBe(false);
    expect(res.spenderPass).toBe(true);
    expect(res.isSdkDataPass).toBe(false);
  });

  it("fails a foreign router", () => {
    const res = verifySdk({
      chain: CHAINS_ENUM.ETH,
      dexId: DEX_ENUM.ONEINCH,
      slippage: 1,
      data: quote({ tx: { ...quote().tx, to: ATTACKER } }),
      payTokenId: USDC,
      receiveTokenId: WETH,
      nativeTokenAddress: ETH_NATIVE,
      chainId: 1,
      userAddress: USER,
    });
    expect(res.routerPass).toBe(false);
    expect(res.isSdkDataPass).toBe(false);
  });

  it("uses receiveTokenId as CREATE2 candidate in verifySdk for 1inch and 0xAPIV2", () => {
    const bscNative = CHAINS[CHAINS_ENUM.BSC].nativeTokenAddress;
    const usdtBsc = "0x55d398326f99059ff775485246999027b3197955";
    const usdcBsc = "0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d";
    const longTail = "0x21caef8a43163eea865baee23b9c2e327696a3bf";
    const pancakeV2LongTailPool = "0x66368157821458adf6875ceba349cfa2b5e69ffc";
    const pancakeV2UsdtUsdcPool = "0xec6557348085aa57c72514d67070dc863c0a5a8c";

    // 1. 1inch BSC ethUnoswap -> long-tail token via PancakeSwap V2
    const oneInchIface = new Interface([
      "function ethUnoswap(uint256 minReturn,uint256 dex)",
    ]);
    const oneInchRouterBsc =
      DEX_ROUTER_WHITELIST[DEX_ENUM.ONEINCH][CHAINS_ENUM.BSC];
    const oneInchData = oneInchIface.encodeFunctionData("ethUnoswap", [
      "990000",
      EthersBigNumber.from(pancakeV2LongTailPool),
    ]);
    const oneInchRes = verifySdk({
      chain: CHAINS_ENUM.BSC,
      dexId: DEX_ENUM.ONEINCH,
      slippage: 1,
      data: {
        tx: {
          from: USER,
          to: oneInchRouterBsc,
          data: oneInchData,
          value: "1000000",
        },
        fromToken: bscNative,
        fromTokenAmount: "1000000",
        toToken: longTail,
        toTokenAmount: "1000000",
        spender: oneInchRouterBsc,
      },
      payTokenId: bscNative,
      receiveTokenId: longTail,
      nativeTokenAddress: bscNative,
      chainId: 56,
      userAddress: USER,
    });
    expect(oneInchRes.isSdkDataPass).toBe(true);
    expect(oneInchRes.decoded?.toToken.toLowerCase()).toBe(longTail);

    // 2. 0xAPIV2 UNISWAPV2 pool NOT in ZEROX_V2_POOLS (BSC Pancake V2 USDT -> USDC)
    const zeroxIface = new Interface([
      "function exec(address operator,address token,uint256 amount,address target,bytes data)",
      "function execute((address recipient,address buyToken,uint256 minAmountOut) slippage,bytes[] actions,bytes32 zid)",
      "function UNISWAPV2(address recipient,address sellToken,uint256 ppm,address pool,uint24 swapInfo,uint256 amountOutMin)",
    ]);
    const zeroxRouterBsc =
      DEX_ROUTER_WHITELIST[DEX_ENUM.ZEROXAPIV2][CHAINS_ENUM.BSC];
    const settler = "0x3333333333333333333333333333333333333333";
    // usdtBsc (0x55d3...) < usdcBsc (0x8ac7...), so sellToken is token0 => swapInfo & 1 === 1
    const v2Action = zeroxIface.encodeFunctionData("UNISWAPV2", [
      USER,
      usdtBsc,
      1000000,
      pancakeV2UsdtUsdcPool,
      (25 << 8) | 1,
      "990000",
    ]);
    const executeData = zeroxIface.encodeFunctionData("execute", [
      { recipient: ZERO, buyToken: ZERO, minAmountOut: 0 },
      [v2Action],
      "0x" + "00".repeat(32),
    ]);
    const execData = zeroxIface.encodeFunctionData("exec", [
      settler,
      usdtBsc,
      "1000000",
      settler,
      executeData,
    ]);
    const zeroxRes = verifySdk({
      chain: CHAINS_ENUM.BSC,
      dexId: DEX_ENUM.ZEROXAPIV2,
      slippage: 1,
      data: {
        tx: {
          from: USER,
          to: zeroxRouterBsc,
          data: execData,
          value: "0",
        },
        fromToken: usdtBsc,
        fromTokenAmount: "1000000",
        toToken: usdcBsc,
        toTokenAmount: "1000000",
        spender: zeroxRouterBsc,
      },
      payTokenId: usdtBsc,
      receiveTokenId: usdcBsc,
      nativeTokenAddress: bscNative,
      chainId: 56,
      userAddress: USER,
    });
    expect(zeroxRes.isSdkDataPass).toBe(true);
    expect(zeroxRes.decoded?.toToken.toLowerCase()).toBe(usdcBsc);

    // Ensure mismatched quote token cannot spoof a different V2 pool.
    const spoofedRes = verifySdk({
      chain: CHAINS_ENUM.BSC,
      dexId: DEX_ENUM.ONEINCH,
      slippage: 1,
      data: {
        tx: {
          from: USER,
          to: oneInchRouterBsc,
          data: oneInchData,
          value: "1000000",
        },
        fromToken: bscNative,
        fromTokenAmount: "1000000",
        toToken: ATTACKER,
        toTokenAmount: "1000000",
        spender: oneInchRouterBsc,
      },
      payTokenId: bscNative,
      receiveTokenId: ATTACKER,
      nativeTokenAddress: bscNative,
      chainId: 56,
      userAddress: USER,
    });
    expect(spoofedRes.isSdkDataPass).toBe(false);
    expect(spoofedRes.decodeFailure?.detail).toBe("oneinch_v2_pool_unmatched");
  });

  it("populates minReceiveDiagnostic when min_receive fails without changing calldataMismatch", () => {
    const oneInchIface = new Interface([
      "function swap(address executor,(address srcToken,address dstToken,address srcReceiver,address dstReceiver,uint256 amount,uint256 minReturnAmount,uint256 flags) desc,bytes data)",
    ]);
    const swapData = oneInchIface.encodeFunctionData("swap", [
      USER,
      {
        srcToken: USDC,
        dstToken: WETH,
        srcReceiver: USER,
        dstReceiver: USER,
        amount: "1000000",
        minReturnAmount: "800000000000000000", // expected min = 990000000000000000 (~19.2% shortfall)
        flags: 0,
      },
      "0x",
    ]);
    const res = verifySdk({
      chain: CHAINS_ENUM.ETH,
      dexId: DEX_ENUM.ONEINCH,
      slippage: 1,
      data: quote({
        tx: { from: USER, to: ONEINCH_ETH, data: swapData, value: "0" },
        toTokenAmount: "1000000000000000000",
      }),
      payTokenId: USDC,
      receiveTokenId: WETH,
      nativeTokenAddress: ETH_NATIVE,
      chainId: 1,
      userAddress: USER,
    });
    expect(res.callDataPass).toBe(false);
    expect(res.calldataMismatch).toEqual(["min_receive"]);
    expect(res.minReceiveDiagnostic).toEqual({
      shortfallBucket: "10_to_20_pct",
      slippageBucket: "0_5_to_1_pct",
    });
  });
});

describe("returned_null and min_receive diagnostics", () => {
  it("reports fine-grained detail codes for 1inch and 0xAPIV2 returned_null failures", () => {
    const oneInchIface = new Interface([
      "function unoswap(uint256 token,uint256 amount,uint256 minReturn,uint256 dex)",
    ]);
    const unsupportedProtoData = oneInchIface.encodeFunctionData("unoswap", [
      USDC,
      "1000",
      "900",
      EthersBigNumber.from(ATTACKER).or(EthersBigNumber.from(3).shl(253)),
    ]);
    expect(
      decodeSwapCalldataWithDiagnostics(DEX_ENUM.ONEINCH, {
        chainId: 1,
        from: USER,
        to: ONEINCH_ETH,
        data: unsupportedProtoData,
        value: "0",
      }).decodeFailure
    ).toEqual({
      reason: "returned_null",
      selector: "0x83800a8e",
      detail: "oneinch_unsupported_protocol",
    });

    const unknownCurveData = oneInchIface.encodeFunctionData("unoswap", [
      USDC,
      "1000",
      "900",
      EthersBigNumber.from(ATTACKER).or(EthersBigNumber.from(2).shl(253)),
    ]);
    expect(
      decodeSwapCalldataWithDiagnostics(DEX_ENUM.ONEINCH, {
        chainId: 1,
        from: USER,
        to: ONEINCH_ETH,
        data: unknownCurveData,
        value: "0",
      }).decodeFailure
    ).toEqual({
      reason: "returned_null",
      selector: "0x83800a8e",
      detail: "oneinch_curve_unknown_pool",
    });

    // 0xAPIV2 unsupported inner terminal action surfaces 4-byte action selector only
    const zeroxIface = new Interface([
      "function exec(address operator,address token,uint256 amount,address target,bytes data)",
      "function execute((address recipient,address buyToken,uint256 minAmountOut) slippage,bytes[] actions,bytes32 zid)",
    ]);
    const settler = "0x3333333333333333333333333333333333333333";
    const unknownAction = "0x12345678" + "aa".repeat(32);
    const executeData = zeroxIface.encodeFunctionData("execute", [
      { recipient: ZERO, buyToken: ZERO, minAmountOut: 0 },
      [unknownAction],
      "0x" + "00".repeat(32),
    ]);
    const execData = zeroxIface.encodeFunctionData("exec", [
      settler,
      USDC,
      "1000",
      settler,
      executeData,
    ]);
    expect(
      decodeSwapCalldataWithDiagnostics(DEX_ENUM.ZEROXAPIV2, {
        chainId: 1,
        from: USER,
        to: DEX_ROUTER_WHITELIST[DEX_ENUM.ZEROXAPIV2][CHAINS_ENUM.ETH],
        data: execData,
        value: "0",
      }).decodeFailure
    ).toEqual({
      reason: "returned_null",
      selector: "0x2213bc0b",
      detail: "zerox_unsupported_action:0x12345678",
    });

    // Excluded BSC PancakeSwap V3 pool returns oneinch_v3_pool_unmatched
    const pancakeV3BscPool = "0x36696169c63e42cd08ce11f5deebbcebae652050";
    const usdtBsc = "0x55d398326f99059ff775485246999027b3197955";
    const wbnb = WrapTokenAddressMap[CHAINS_ENUM.BSC];
    const pancakeV3UnoswapData = oneInchIface.encodeFunctionData("unoswap", [
      usdtBsc,
      "1000",
      "900",
      EthersBigNumber.from(pancakeV3BscPool)
        .or(EthersBigNumber.from(1).shl(253))
        .or(EthersBigNumber.from(1).shl(247)),
    ]);
    expect(
      decodeSwapCalldataWithDiagnostics(
        DEX_ENUM.ONEINCH,
        {
          chainId: 56,
          from: USER,
          to: DEX_ROUTER_WHITELIST[DEX_ENUM.ONEINCH][CHAINS_ENUM.BSC],
          data: pancakeV3UnoswapData,
          value: "0",
        },
        { candidateTokens: [wbnb] }
      ).decodeFailure
    ).toEqual({
      reason: "returned_null",
      selector: "0x83800a8e",
      detail: "oneinch_v3_pool_unmatched",
    });

    // Excluded BSC BakerySwap V2 pool returns zerox_v2_pool_unmatched
    const bakerySwapBscPool = "0x087a49f79cab8cc13f8a44f9d6e0b2487a9d28e3";
    const usdcBsc = "0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d";
    const zeroxV2Iface = new Interface([
      "function exec(address operator,address token,uint256 amount,address target,bytes data)",
      "function execute((address recipient,address buyToken,uint256 minAmountOut) slippage,bytes[] actions,bytes32 zid)",
      "function UNISWAPV2(address recipient,address sellToken,uint256 ppm,address pool,uint24 swapInfo,uint256 amountOutMin)",
    ]);
    const bakeryAction = zeroxV2Iface.encodeFunctionData("UNISWAPV2", [
      USER,
      usdtBsc,
      1000000,
      bakerySwapBscPool,
      1,
      "900",
    ]);
    const bakeryExecuteData = zeroxV2Iface.encodeFunctionData("execute", [
      { recipient: ZERO, buyToken: ZERO, minAmountOut: 0 },
      [bakeryAction],
      "0x" + "00".repeat(32),
    ]);
    const bakeryExecData = zeroxV2Iface.encodeFunctionData("exec", [
      settler,
      usdtBsc,
      "1000",
      settler,
      bakeryExecuteData,
    ]);
    expect(
      decodeSwapCalldataWithDiagnostics(
        DEX_ENUM.ZEROXAPIV2,
        {
          chainId: 56,
          from: USER,
          to: DEX_ROUTER_WHITELIST[DEX_ENUM.ZEROXAPIV2][CHAINS_ENUM.BSC],
          data: bakeryExecData,
          value: "0",
        },
        { candidateTokens: [usdcBsc] }
      ).decodeFailure
    ).toEqual({
      reason: "returned_null",
      selector: "0x2213bc0b",
      detail: "zerox_v2_pool_unmatched",
    });
  });

  it.each([
    ["950000", "1000000", 0.01, undefined],
    [
      "0",
      "1000000",
      0.01,
      {
        shortfallBucket: "zero_or_negative_min_receive",
        slippageBucket: "0_5_to_1_pct",
      },
    ],
    [
      "1000",
      "0",
      0.003,
      {
        shortfallBucket: "invalid_quote_minimum",
        slippageBucket: "lt_0_5_pct",
      },
    ],
    [
      "920000",
      "1000000",
      0.01,
      { shortfallBucket: "5_to_10_pct", slippageBucket: "0_5_to_1_pct" },
    ],
    [
      "850000",
      "1000000",
      0.02,
      { shortfallBucket: "10_to_20_pct", slippageBucket: "1_to_3_pct" },
    ],
    [
      "600000",
      "1000000",
      0.05,
      { shortfallBucket: "20_to_50_pct", slippageBucket: "3_to_5_pct" },
    ],
    [
      "400000",
      "1000000",
      0.15,
      { shortfallBucket: "over_50_pct", slippageBucket: "over_10_pct" },
    ],
  ])(
    "classifies min_receive diagnostic (%s vs %s at slippage %s)",
    (minReceiveToTokenAmount, toTokenAmount, slippageRatio, expected) => {
      expect(
        getMinReceiveDiagnostic(
          { minReceiveToTokenAmount },
          { toTokenAmount },
          slippageRatio
        )
      ).toEqual(expected);
    }
  );
});

import { CHAINS_ENUM } from "../src/chains";
import type { ChainEnum } from "../src/chains";
import { Interface } from "@ethersproject/abi";
import type { OpenApiService } from "@rabby-wallet/rabby-api";
import {
  ARC_ERC20_USDC,
  DEX_ENUM,
  calldataMismatchReasons,
  DEX_ROUTER_WHITELIST,
  DEX_SPENDER_WHITELIST,
  DEX_SUPPORT_CHAINS,
  UNI_NATIVE_TO_ADDRESSES,
  decodeCalldata,
  getQuote,
  verifyRouterAndSpender,
  verifySdk,
} from "../src";
import { OneInchABI } from "../src/abi";
import { resolveSwapTxValue } from "../src/utils";

const ARC = CHAINS_ENUM.ARC;
const routerWhitelist = DEX_ROUTER_WHITELIST as Record<
  string,
  Record<string, string>
>;
const spenderWhitelist = DEX_SPENDER_WHITELIST as Record<
  string,
  Record<string, string>
>;
const uniNativeToAddresses = UNI_NATIVE_TO_ADDRESSES as Record<string, string>;

const ARC_NATIVE = "arc";
const UNI_ROUTER = "0x8702463e73f74d0b6765aBceb314Ef07aCb92650";
const UNI_SPENDER = "0x02E5be68D46DAc0B524905bfF209cf47EE6dB2a9";
const CRCL = "0x2ba0f44bdfc17fba30eda9cdbecb908ca45b043b";
const ARCHITECTS = "0x8bcb94279fc2c984ec34e0c1f2192df8c69ea4f0";

describe("Arc DEX configuration", () => {
  it.each([
    [DEX_ENUM.ONEINCH, "0xE08CAb0828a67291EC4Af1FB3e7f867e206A6bdA"],
    [DEX_ENUM.KYBERSWAP, "0x6131B5fae19EA4f9D964eAc0408E4408b66337b5"],
    [DEX_ENUM.ZEROXAPIV2, "0x0000000000001fF3684f28c67538d4D072C22734"],
  ])("supports %s with the same Arc router and spender", (dex, address) => {
    expect(DEX_SUPPORT_CHAINS[dex]).toContain(ARC);
    expect(routerWhitelist[dex][ARC].toLowerCase()).toBe(address.toLowerCase());
    expect(spenderWhitelist[dex][ARC].toLowerCase()).toBe(
      address.toLowerCase()
    );
  });

  it("uses the Uni proxy by default and Universal Router for native inputs", () => {
    expect(DEX_SUPPORT_CHAINS[DEX_ENUM.UNI]).toContain(ARC);
    expect(routerWhitelist[DEX_ENUM.UNI][ARC].toLowerCase()).toBe(
      UNI_SPENDER.toLowerCase()
    );
    expect(spenderWhitelist[DEX_ENUM.UNI][ARC].toLowerCase()).toBe(
      UNI_SPENDER.toLowerCase()
    );
    expect(uniNativeToAddresses[ARC].toLowerCase()).toBe(
      UNI_ROUTER.toLowerCase()
    );
  });
});

describe("Arc Uni router validation", () => {
  it.each([
    ["native USDC", ARC_NATIVE, UNI_ROUTER, UNI_SPENDER],
    ["ERC20 USDC", ARC_ERC20_USDC, UNI_ROUTER, UNI_SPENDER],
    ["CRCL", CRCL, UNI_SPENDER, UNI_ROUTER],
  ])("accepts only the correct entry point for %s", (_, payTokenId, router, wrongRouter) => {
    const params = {
      chain: ARC,
      dexId: DEX_ENUM.UNI,
      payTokenId,
      receiveTokenId: ARCHITECTS,
      nativeTokenAddress: ARC_NATIVE,
      spender: UNI_SPENDER,
    };

    expect(verifyRouterAndSpender({ ...params, router })).toEqual([true, true]);
    expect(
      verifyRouterAndSpender({ ...params, router: wrongRouter })
    ).toEqual([false, true]);
  });

  it("rejects Universal Router as the spender for CRCL", () => {
    expect(
      verifyRouterAndSpender({
        chain: ARC,
        dexId: DEX_ENUM.UNI,
        payTokenId: CRCL,
        receiveTokenId: ARCHITECTS,
        nativeTokenAddress: ARC_NATIVE,
        router: UNI_SPENDER,
        spender: UNI_ROUTER,
      })
    ).toEqual([true, false]);
  });
});

describe("Arc Uni 0x3600 USDC native value", () => {
  it.each([ARC_NATIVE, ARC_ERC20_USDC])("scales USDC value when the API pay token is %s", (payTokenId) => {
    expect(
      resolveSwapTxValue({
        dex: DEX_ENUM.UNI,
        chain: ARC,
        fromToken: ARC_ERC20_USDC,
        payTokenId,
        nativeTokenAddress: ARC_NATIVE,
        amount: "1000000",
      })
    ).toBe("1000000000000000000");
  });

  it("does not attach native value when Uni pays CRCL", () => {
    expect(
      resolveSwapTxValue({
        dex: DEX_ENUM.UNI,
        chain: ARC,
        fromToken: CRCL,
        payTokenId: CRCL,
        nativeTokenAddress: ARC_NATIVE,
        amount: "1400000000000000",
      })
    ).toBe("0");
  });

  it("keeps native-in quotes unscaled", () => {
    expect(
      resolveSwapTxValue({
        dex: DEX_ENUM.UNI,
        chain: ARC,
        fromToken: ARC_NATIVE,
        payTokenId: ARC_NATIVE,
        nativeTokenAddress: ARC_NATIVE,
        amount: "1000000000000000000",
      })
    ).toBe("1000000000000000000");
  });

  it("does not attach native value for other Arc aggregators paying 0x3600 USDC", () => {
    expect(
      resolveSwapTxValue({
        dex: DEX_ENUM.KYBERSWAP,
        chain: ARC,
        fromToken: ARC_ERC20_USDC,
        payTokenId: ARC_ERC20_USDC,
        nativeTokenAddress: ARC_NATIVE,
        amount: "1000000",
      })
    ).toBe("0");
  });
});

describe("Arc native pay amount", () => {
  const USER = "0x1111111111111111111111111111111111111111";
  const EEEE = "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE";
  const ONEINCH_ROUTER = "0xE08CAb0828a67291EC4Af1FB3e7f867e206A6bdA";
  const oneInch = new Interface(OneInchABI);

  const quoteWith = async ({
    dex,
    chain = ARC,
    fromToken,
    amount,
    payTokenId = fromToken,
    to = ONEINCH_ROUTER,
    data = "0x",
  }: {
    dex: DEX_ENUM;
    chain?: ChainEnum;
    fromToken: string;
    amount: string;
    payTokenId?: string;
    to?: string;
    data?: string;
  }) => {
    const api = {
      getSwapQuote: jest.fn().mockResolvedValue({
        pay_token: { id: payTokenId, decimals: 18 },
        receive_token: { id: CRCL, decimals: 18 },
        receive_token_raw_amount: "1000000",
        dex_swap_to: to,
        dex_swap_calldata: data,
      }),
    };
    const quote = await getQuote(
      dex,
      {
        chain,
        chainServerId: "",
        nativeTokenAddress: "",
        fromToken,
        toToken: CRCL,
        fromTokenDecimals: 18,
        amount,
        userAddress: USER,
        slippage: 1,
        insufficient: false,
      },
      api as unknown as OpenApiService
    );
    return {
      quote,
      requestedAmount: api.getSwapQuote.mock.calls[0][0].pay_token_raw_amount,
    };
  };

  // 0x47e7a7e040936cb6b26006c5ebf13c4d381c256a7469bba0c18d49d2b92bcb3b
  it("keeps the 1inch msg.value equal to the calldata amount", async () => {
    const requested = "549563014065126000000";
    const routed = "549563014000000000000";
    const data = oneInch.encodeFunctionData("swap", [
      USER,
      {
        srcToken: EEEE,
        dstToken: CRCL,
        srcReceiver: USER,
        dstReceiver: USER,
        amount: routed,
        minReturnAmount: "990000",
        flags: 0,
      },
      "0x",
    ]);
    const { quote, requestedAmount } = await quoteWith({
      dex: DEX_ENUM.ONEINCH,
      fromToken: ARC_NATIVE,
      amount: requested,
      data,
    });

    expect(requestedAmount).toBe(routed);
    expect(quote.fromTokenAmount).toBe(routed);
    expect(quote.tx.value).toBe(routed);
    expect(
      decodeCalldata(DEX_ENUM.ONEINCH, { ...quote.tx, chainId: 5042 })
        ?.fromTokenAmount
    ).toBe(quote.tx.value);

    const verify = (fromTokenAmount: string) =>
      verifySdk({
        chain: ARC,
        chainId: 5042,
        dexId: DEX_ENUM.ONEINCH,
        slippage: 1,
        data: { ...quote, fromTokenAmount },
        payTokenId: ARC_NATIVE,
        receiveTokenId: CRCL,
        nativeTokenAddress: ARC_NATIVE,
        userAddress: USER,
      }).isSdkDataPass;
    expect(verify(quote.fromTokenAmount)).toBe(true);
    expect(verify(requested)).toBe(true);
  });

  it.each(
    Object.values(DEX_ENUM).filter(
      (dex) =>
        dex !== DEX_ENUM.WRAPTOKEN && DEX_SUPPORT_CHAINS[dex].includes(ARC)
    )
  )("drops sub-ERC20 precision for %s", async (dex) => {
    const { quote, requestedAmount } = await quoteWith({
      dex,
      fromToken: ARC_NATIVE,
      amount: "40011354258005360000",
    });

    expect(requestedAmount).toBe("40011354000000000000");
    expect(quote.fromTokenAmount).toBe("40011354000000000000");
    expect(quote.tx.value).toBe("40011354000000000000");
  });

  it.each(["40011354000000000000", "1000000000000", "0"])(
    "keeps %s, which already fits ERC20 precision",
    async (amount) => {
      const { quote, requestedAmount } = await quoteWith({
        dex: DEX_ENUM.ONEINCH,
        fromToken: ARC_NATIVE,
        amount,
      });

      expect(requestedAmount).toBe(amount);
      expect(quote.fromTokenAmount).toBe(amount);
      expect(quote.tx.value).toBe(amount);
    }
  );

  it.each([
    [CHAINS_ENUM.ETH, "eth"],
    [CHAINS_ENUM.HOOD, "hood"],
  ])("keeps full native precision on %s", async (chain, native) => {
    const amount = "549563014065126123";
    const { quote, requestedAmount } = await quoteWith({
      dex: DEX_ENUM.ONEINCH,
      chain,
      fromToken: native,
      amount,
    });

    expect(requestedAmount).toBe(amount);
    expect(quote.fromTokenAmount).toBe(amount);
    expect(quote.tx.value).toBe(amount);
  });

  it("keeps full precision for Arc ERC20 inputs", async () => {
    const amount = "1400000000000000123";
    const { quote, requestedAmount } = await quoteWith({
      dex: DEX_ENUM.ONEINCH,
      fromToken: CRCL,
      amount,
    });

    expect(requestedAmount).toBe(amount);
    expect(quote.fromTokenAmount).toBe(amount);
    expect(quote.tx.value).toBe("0");
  });

  it.each([
    [DEX_ENUM.UNI, ARC_NATIVE, "1000001000000000000"],
    [DEX_ENUM.UNI, ARC_ERC20_USDC, "1000001000000000000"],
    [DEX_ENUM.KYBERSWAP, ARC_ERC20_USDC, "0"],
  ])(
    "keeps the 0x3600 USDC amount for %s when the API pay token is %s",
    async (dex, payTokenId, value) => {
      const { quote, requestedAmount } = await quoteWith({
        dex,
        fromToken: ARC_ERC20_USDC,
        payTokenId,
        amount: "1000001",
      });

      expect(requestedAmount).toBe("1000001");
      expect(quote.fromTokenAmount).toBe("1000001");
      expect(quote.tx.value).toBe(value);
    }
  );
});

describe("Arc native calldata amount check", () => {
  const requested = "549563014065126000000";
  const routed = "549563014000000000000";
  const check = (dexId: DEX_ENUM, fromTokenAmount: string, chainId = 5042) =>
    calldataMismatchReasons({
      dexId,
      slippage: 0.01,
      tx: { from: "", to: "", data: "0x", value: routed, chainId },
      data: {
        fromToken: ARC_NATIVE,
        fromTokenAmount,
        toToken: CRCL,
        toTokenAmount: "1000000",
      } as any,
      decoded: {
        fromToken: ARC_NATIVE,
        fromTokenAmount: routed,
        toToken: CRCL,
        minReceiveToTokenAmount: "990000",
      } as any,
    });

  it.each([DEX_ENUM.ONEINCH, DEX_ENUM.KYBERSWAP, DEX_ENUM.ZEROXAPIV2])(
    "accepts the unfloored request amount for %s",
    (dex) => {
      expect(check(dex, routed)).toEqual([]);
      expect(check(dex, requested)).toEqual([]);
    }
  );

  it.each([DEX_ENUM.KYBERSWAP, DEX_ENUM.ZEROXAPIV2])(
    "still rejects a real amount difference for %s",
    (dex) => {
      expect(check(dex, "549563015000000000000")).toEqual(["from_amount"]);
      expect(check(dex, requested, 1)).toEqual(["from_amount"]);
    }
  );
});

import { Interface } from "@ethersproject/abi";
import type { OpenApiService } from "@rabby-wallet/rabby-api";
import { CHAINS_ENUM } from "../src/chains";
import { KyberswapABI } from "../src/abi";
import {
  DEX_ENUM,
  DEX_ROUTER_WHITELIST,
  DEX_SPENDER_WHITELIST,
  DEX_SUPPORT_CHAINS,
  getQuote,
  getRouter,
  getSpender,
  verifyRouterAndSpender,
  verifySdk,
} from "../src";

const INK = CHAINS_ENUM.INK;
const NATIVE = "ink";
const WETH = "0x4200000000000000000000000000000000000006";
const USDC = "0x2d270e6886d130d724215a266106e6832161eaed";
const USER = "0x1111111111111111111111111111111111111111";
const ATTACKER = "0x2222222222222222222222222222222222222222";
const EEEE = "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE";
const KYBERSWAP_ROUTER = "0x6131B5fae19EA4f9D964eAc0408E4408b66337b5";

const kyberInterface = new Interface(KyberswapABI);

describe("Ink KyberSwap configuration", () => {
  it("supports KyberSwap with its Ink router and spender", () => {
    expect(DEX_SUPPORT_CHAINS[DEX_ENUM.KYBERSWAP]).toContain(INK);
    expect(DEX_ROUTER_WHITELIST[DEX_ENUM.KYBERSWAP][INK]).toBe(
      KYBERSWAP_ROUTER
    );
    expect(DEX_SPENDER_WHITELIST[DEX_ENUM.KYBERSWAP][INK]).toBe(
      KYBERSWAP_ROUTER
    );
    expect(getRouter(DEX_ENUM.KYBERSWAP, INK, USDC, NATIVE)).toBe(
      KYBERSWAP_ROUTER
    );
    expect(getSpender(DEX_ENUM.KYBERSWAP, INK)).toBe(KYBERSWAP_ROUTER);
  });

  it("rejects mismatched router or spender on Ink", () => {
    expect(
      verifyRouterAndSpender({
        chain: INK,
        dexId: DEX_ENUM.KYBERSWAP,
        router: KYBERSWAP_ROUTER,
        spender: KYBERSWAP_ROUTER,
        payTokenId: USDC,
        receiveTokenId: WETH,
        nativeTokenAddress: NATIVE,
      })
    ).toEqual([true, true]);

    expect(
      verifyRouterAndSpender({
        chain: INK,
        dexId: DEX_ENUM.KYBERSWAP,
        router: ATTACKER,
        spender: ATTACKER,
        payTokenId: USDC,
        receiveTokenId: WETH,
        nativeTokenAddress: NATIVE,
      })
    ).toEqual([false, false]);
  });

  it.each([
    { fromToken: NATIVE, toToken: USDC },
    { fromToken: USDC, toToken: NATIVE },
    { fromToken: WETH, toToken: USDC },
  ])(
    "quotes and verifies $fromToken -> $toToken on Ink",
    async ({ fromToken, toToken }) => {
      const srcToken = fromToken === NATIVE ? EEEE : fromToken;
      const dstToken = toToken === NATIVE ? EEEE : toToken;
      const data = kyberInterface.encodeFunctionData("swap", [
        {
          callTarget: USER,
          approveTarget: USER,
          targetData: "0x",
          desc: {
            srcToken,
            dstToken,
            srcReceivers: [],
            srcAmounts: [],
            feeReceivers: [],
            feeAmounts: [],
            dstReceiver: USER,
            amount: "1000",
            minReturnAmount: "990",
            flags: 0,
            permit: "0x",
          },
          clientData: "0x",
        },
      ]);

      const decimals = fromToken === USDC ? 6 : 18;
      const api = {
        getSwapQuote: jest.fn().mockResolvedValue({
          pay_token: { id: fromToken, decimals },
          receive_token: { id: toToken, decimals: toToken === USDC ? 6 : 18 },
          receive_token_raw_amount: "1000",
          dex_swap_to: KYBERSWAP_ROUTER,
          dex_swap_calldata: data,
        }),
      };

      const quote = await getQuote(
        DEX_ENUM.KYBERSWAP,
        {
          chain: INK,
          chainServerId: "",
          nativeTokenAddress: "",
          fromToken,
          toToken,
          fromTokenDecimals: decimals,
          amount: "1000",
          userAddress: USER,
          slippage: 1,
          insufficient: false,
        },
        api as unknown as OpenApiService
      );

      expect(api.getSwapQuote).toHaveBeenCalledWith(
        expect.objectContaining({
          chain_id: NATIVE,
          dex_id: "ink_kyberswap",
          pay_token_id: fromToken,
          receive_token_id: toToken,
          slippage: 0.01,
        })
      );
      expect(quote.tx.value).toBe(fromToken === NATIVE ? "1000" : "0");

      const result = verifySdk({
        chain: INK,
        chainId: 57073,
        dexId: DEX_ENUM.KYBERSWAP,
        slippage: 1,
        data: quote,
        payTokenId: fromToken,
        receiveTokenId: toToken,
        nativeTokenAddress: NATIVE,
        userAddress: USER,
      });
      expect(result.isSdkDataPass).toBe(true);
      expect(result.decoded?.fromToken.toLowerCase()).toBe(fromToken);
      expect(result.decoded?.toToken.toLowerCase()).toBe(toToken);
      expect(result.decoded).toMatchObject({
        fromTokenAmount: "1000",
        minReceiveToTokenAmount: "990",
        toTokenReceiver: USER,
      });
    }
  );
});

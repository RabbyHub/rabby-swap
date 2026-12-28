import { Interface } from "@ethersproject/abi";
import type { OpenApiService } from "@rabby-wallet/rabby-api";
import { CHAINS_ENUM } from "../src/chains";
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
import { ZeroXABIV2 } from "../src/abi";
import { NULL_ADDRESS } from "../src/utils";

const XLAYER = CHAINS_ENUM.XLAYER;
const NATIVE = "xlayer";
const WOKB = "0xe538905cf8410324e03a5a23c1c177a474d59b2b";
const USDC = "0xb6ceceab302e2e4948951ee7843fc24e92933061";
const USER = "0x1111111111111111111111111111111111111111";
const SETTLER = "0x2222222222222222222222222222222222222222";
const ATTACKER = "0x3333333333333333333333333333333333333333";
const EEEE = "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE";
const ALLOWANCE_HOLDER = "0x0000000000001fF3684f28c67538d4D072C22734";

const zeroX = new Interface(ZeroXABIV2);

describe("X Layer 0x API v2 configuration", () => {
  it("supports 0x API v2 with its X Layer AllowanceHolder router and spender", () => {
    expect(DEX_SUPPORT_CHAINS[DEX_ENUM.ZEROXAPIV2]).toContain(XLAYER);
    expect(DEX_ROUTER_WHITELIST[DEX_ENUM.ZEROXAPIV2][XLAYER]).toBe(
      ALLOWANCE_HOLDER
    );
    expect(DEX_SPENDER_WHITELIST[DEX_ENUM.ZEROXAPIV2][XLAYER]).toBe(
      ALLOWANCE_HOLDER
    );
    expect(getRouter(DEX_ENUM.ZEROXAPIV2, XLAYER, USDC, NATIVE)).toBe(
      ALLOWANCE_HOLDER
    );
    expect(getSpender(DEX_ENUM.ZEROXAPIV2, XLAYER)).toBe(ALLOWANCE_HOLDER);
  });

  it("rejects mismatched router or spender on X Layer", () => {
    expect(
      verifyRouterAndSpender({
        chain: XLAYER,
        dexId: DEX_ENUM.ZEROXAPIV2,
        router: ALLOWANCE_HOLDER,
        spender: ALLOWANCE_HOLDER,
        payTokenId: USDC,
        receiveTokenId: WOKB,
        nativeTokenAddress: NATIVE,
      })
    ).toEqual([true, true]);

    expect(
      verifyRouterAndSpender({
        chain: XLAYER,
        dexId: DEX_ENUM.ZEROXAPIV2,
        router: ATTACKER,
        spender: ATTACKER,
        payTokenId: USDC,
        receiveTokenId: WOKB,
        nativeTokenAddress: NATIVE,
      })
    ).toEqual([false, false]);
  });

  it.each([
    { fromToken: NATIVE, toToken: USDC },
    { fromToken: USDC, toToken: NATIVE },
    { fromToken: WOKB, toToken: USDC },
  ])(
    "quotes and verifies $fromToken -> $toToken on X Layer",
    async ({ fromToken, toToken }) => {
      const input = fromToken === NATIVE ? NULL_ADDRESS : fromToken;
      const output = toToken === NATIVE ? EEEE : toToken;
      const data = zeroX.encodeFunctionData("exec", [
        SETTLER,
        input,
        "1000",
        SETTLER,
        zeroX.encodeFunctionData("execute", [
          [USER, output, "990"],
          [],
          `0x${"00".repeat(32)}`,
        ]),
      ]);

      const decimals = fromToken === USDC ? 6 : 18;
      const api = {
        getSwapQuote: jest.fn().mockResolvedValue({
          pay_token: { id: fromToken, decimals },
          receive_token: { id: toToken, decimals: toToken === USDC ? 6 : 18 },
          receive_token_raw_amount: "1000",
          dex_swap_to: ALLOWANCE_HOLDER,
          dex_swap_calldata: data,
        }),
      };

      const quote = await getQuote(
        DEX_ENUM.ZEROXAPIV2,
        {
          chain: XLAYER,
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
          dex_id: "xlayer_matcha_v2",
          pay_token_id: fromToken,
          receive_token_id: toToken,
          slippage: 0.01,
        })
      );
      expect(quote.tx.value).toBe(fromToken === NATIVE ? "1000" : "0");

      const result = verifySdk({
        chain: XLAYER,
        chainId: 196,
        dexId: DEX_ENUM.ZEROXAPIV2,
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

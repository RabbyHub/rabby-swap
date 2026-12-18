import { Interface } from "@ethersproject/abi";
import { BigNumber } from "@ethersproject/bignumber";
import { DEX_ENUM } from "../src/consts";
import { decodeCalldata } from "../src/quote";

const router = "0x111111125421ca6dc452d289314280a0f8842a65";
const sender = "0x1111111111111111111111111111111111111111";
const usdt = "0x55d398326f99059ff775485246999027b3197955";
const usdc = "0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d";
const wethBase = "0x4200000000000000000000000000000000000006";
const usdcBase = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
const amount = "200000000000000000";
const minimum = "198849285252576062";
const abi = new Interface([
  "function unoswap(uint256 token,uint256 amount,uint256 minReturn,uint256 dex)",
  "function unoswap2(uint256 token,uint256 amount,uint256 minReturn,uint256 dex,uint256 dex2)",
  "function unoswap3(uint256 token,uint256 amount,uint256 minReturn,uint256 dex,uint256 dex2,uint256 dex3)",
  "function ethUnoswap(uint256 minReturn,uint256 dex)",
  "function ethUnoswap2(uint256 minReturn,uint256 dex,uint256 dex2)",
]);
const decode = (data: string, chainId = 56, value = "0") =>
  decodeCalldata(DEX_ENUM.ONEINCH, {
    chainId,
    data,
    value,
    to: router,
    from: sender,
  });
const normalize = (result: ReturnType<typeof decode>) =>
  result &&
  Object.fromEntries(
    Object.entries(result).map(([key, value]) => [key, value.toLowerCase()])
  );
const expected = (fromToken: string, toToken: string) => ({
  fromToken,
  toToken,
  fromTokenAmount: amount,
  minReceiveToTokenAmount: minimum,
  toTokenReceiver: sender,
});

// User-supplied quote, not a mined transaction; the sender was not supplied.
const reportedData =
  "0x83800a8e00000000000000000000000055d398326f99059ff775485246999027b319795500000000000000000000000000000000000000000000000002c68af0bb14000000000000000000000000000000000000000000000000000002c2745f1351f33e08800000000000003b7c458085f8628bfff75d08f1aa415e5c7e85d96bfd7f572a6f45f2";

// Real pools read with getPair/getPool on 2026-11-10 via
// https://bsc-rpc.publicnode.com and https://base-rpc.publicnode.com.
// Calls below are encoded test inputs, not historical transaction fixtures.
const pools = [
  {
    name: "BSC Pancake V1",
    chainId: 56,
    protocol: 0,
    feeNumerator: 998000000,
    factory: "0xbcfccbde45ce874adcb698cc183debcf17952812",
    pool: "0x85f8628bfff75d08f1aa415e5c7e85d96bfd7f57",
    input: usdt,
    output: usdc,
  },
  {
    name: "BSC Pancake V2",
    chainId: 56,
    protocol: 0,
    feeNumerator: 997500000,
    factory: "0xca143ce32fe78f1f7019d7d551a6402fc5350c73",
    pool: "0xec6557348085aa57c72514d67070dc863c0a5a8c",
    input: usdt,
    output: usdc,
  },
  {
    name: "BSC Uniswap V2",
    chainId: 56,
    protocol: 0,
    feeNumerator: 997000000,
    factory: "0x8909dc15e40173ff4699343b6eb8132c65e18ec6",
    pool: "0x6ab0ae46c4b450bc1b4ffcaa192b235134d584b2",
    input: usdt,
    output: usdc,
  },
  {
    name: "BSC Uniswap V3 fee 500",
    chainId: 56,
    protocol: 1,
    feeNumerator: 0,
    factory: "0xdb1d10011ad0ff90774d0c6bb92e5c5c8b4461f7",
    pool: "0xccdfcd1aac447d5b29980f64b831c532a6a33726",
    input: usdt,
    output: usdc,
  },
  {
    name: "Base Uniswap V2",
    chainId: 8453,
    protocol: 0,
    feeNumerator: 997000000,
    factory: "0x8909dc15e40173ff4699343b6eb8132c65e18ec6",
    pool: "0x88a43bbdf9d098eec7bceda4e2494615dfd9bb9c",
    input: wethBase,
    output: usdcBase,
  },
  {
    name: "Base Uniswap V3 fee 500",
    chainId: 8453,
    protocol: 1,
    feeNumerator: 0,
    factory: "0x33128a8fc17869897dce68ed026d694621f6fdfd",
    pool: "0xd0b53d9277642d899df5c87a3966a349a798f224",
    input: wethBase,
    output: usdcBase,
  },
  {
    name: "BSC Biswap V2",
    chainId: 56,
    protocol: 0,
    feeNumerator: 998000000,
    factory: "0x858e3312ed3a876947ea49d572a7c42de08af7ee",
    pool: "0x1483767e665b3591677fd49f724bf7430c18bf83",
    input: usdt,
    output: usdc,
  },
  {
    name: "BSC ApeSwap V2",
    chainId: 56,
    protocol: 0,
    feeNumerator: 998000000,
    factory: "0x0841bd0b734e4f5853f0dd8d7ea041c241fb0da6",
    pool: "0xcd1e0b85b72ea3ecdf8a4b79c7bf9bcff5113829",
    input: usdt,
    output: usdc,
  },
  {
    name: "BSC BabySwap V2",
    chainId: 56,
    protocol: 0,
    feeNumerator: 997000000,
    factory: "0x86407bea2078ea5f5eb5a52b2caa963bc1f889da",
    pool: "0xcc21b0a9a01fcd2103ff75614480bd6a07869053",
    input: usdt,
    output: usdc,
  },
  {
    name: "BSC MDEX V2",
    chainId: 56,
    protocol: 0,
    feeNumerator: 997000000,
    factory: "0x3cd1c46068daea5ebb0d3f55f6915b10648062b8",
    pool: "0x9f4da89774570e27170873befd139a79cb1a3da2",
    input: usdt,
    output: usdc,
  },
  {
    name: "BSC BabyDogeSwap V2",
    chainId: 56,
    protocol: 0,
    feeNumerator: 997000000,
    factory: "0x4693b62e5fc9c0a45f89d62e6300a03c85f43137",
    pool: "0x30949ff5752f82d7ae6d0b0fcecf9f785ac8d95a",
    input: usdt,
    output: usdc,
  },
  {
    name: "BSC JetSwap V2",
    chainId: 56,
    protocol: 0,
    feeNumerator: 997000000,
    factory: "0x0eb58e5c8aa63314ff5547289185cc4583dfcbd5",
    pool: "0xf10f30a1dc215bde9bf65080babeaf6b20a4243c",
    input: usdt,
    output: usdc,
  },
  {
    name: "BSC KnightSwap V2",
    chainId: 56,
    protocol: 0,
    feeNumerator: 997000000,
    factory: "0xf0bc2e21a76513aa7cc2730c7a1d6dee0790751f",
    pool: "0x423496120476272e8ddffb72dff7586502beb43e",
    input: usdt,
    output: "0xe9e7cea3dedca5984780bafc599bd69add087d56",
  },
  {
    name: "BSC PantherSwap V2",
    chainId: 56,
    protocol: 0,
    feeNumerator: 997000000,
    factory: "0x670f55c6284c629c23bae99f585e3f17e8b9fc31",
    pool: "0xb69c2518b9c4433f82eea0d61bce97875575be22",
    input: usdt,
    output: usdc,
  },
];
const direction = BigNumber.from(1).shl(247);
const dexFor = (sample: (typeof pools)[number]) =>
  BigNumber.from(sample.pool)
    .or(BigNumber.from(sample.protocol).shl(253))
    .or(BigNumber.from(sample.feeNumerator).shl(160))
    .or(sample.input < sample.output ? direction : 0);

describe("[1inch] chain-specific unoswap decoding only", () => {
  it.each([
    // Factory.getPair checked at the blocks recorded in evidence.independent.
    [
      43114,
      "0xdf1aa61231ea420041cfd9e92b4d6e3e5575dfed",
      "0xb97ef9ef8734c71904d8002f8b6bc66dd9c48a6e",
      "0x9702230a8ea53601f5cd2dc00fdbc13d4df4a8c7",
    ],
    [
      59144,
      "0xc38cadb38476cb622d784c280fc03b8b2155a0a6",
      "0x176211869ca2b568f2a7d4ee941e073a821ee1ff",
      "0xa219439258ca9da29e9cc4ce5596924745e12b93",
    ],
  ] as const)(
    "decodes V2 without V3 configuration on chain %s",
    (chainId, pool, input, output) => {
      const dex = BigNumber.from(pool)
        .or(BigNumber.from(997000000).shl(160))
        .or(input < output ? direction : 0);
      const data = (value: BigNumber) =>
        abi.encodeFunctionData("unoswap", [input, amount, minimum, value]);
      expect(normalize(decode(data(dex), chainId))).toEqual(expected(input, output));
      expect(decode(data(dex.add(1)), chainId)).toBeNull();
      expect(decode(data(dex.xor(direction)), chainId)).toBeNull();
      expect(decode(data(dex.or(BigNumber.from(1).shl(253))), chainId)).toBeNull();
    }
  );

  it("decodes the exact reported BSC Pancake V1 quote", () => {
    expect(normalize(decode(reportedData))).toEqual(expected(usdt, usdc));
  });

  it.each(pools)("decodes $name in both directions", (sample) => {
    const dex = dexFor(sample);
    expect(
      normalize(
        decode(
          abi.encodeFunctionData("unoswap", [
            sample.input,
            amount,
            minimum,
            dex,
          ]),
          sample.chainId
        )
      )
    ).toEqual(expected(sample.input, sample.output));
    expect(
      normalize(
        decode(
          abi.encodeFunctionData("unoswap", [
            sample.output,
            amount,
            minimum,
            dex.xor(direction),
          ]),
          sample.chainId
        )
      )
    ).toEqual(expected(sample.output, sample.input));
  });

  it.each(pools)(
    "rejects unknown pools and wrong direction for $name",
    (sample) => {
      for (const dex of [
        dexFor(sample).add(1),
        dexFor(sample).xor(direction),
      ]) {
        expect(
          decode(
            abi.encodeFunctionData("unoswap", [
              sample.input,
              amount,
              minimum,
              dex,
            ]),
            sample.chainId
          )
        ).toBeNull();
      }
    }
  );

  it.each([1, 8453, 43114])("rejects the BSC quote on chain %s", (chainId) => {
    expect(decode(reportedData, chainId)).toBeNull();
  });

  it("walks a mixed Pancake V1 / Uniswap V3 route", () => {
    expect(
      normalize(
        decode(
          abi.encodeFunctionData("unoswap2", [
            usdt,
            amount,
            minimum,
            dexFor(pools[0]),
            dexFor(pools[3]).xor(direction),
          ])
        )
      )
    ).toEqual(expected(usdt, usdt));
  });

  it("decodes native input and native output through the Base V3 pool", () => {
    const dex = dexFor(pools[5]);
    expect(
      normalize(
        decode(
          abi.encodeFunctionData("ethUnoswap", [minimum, dex]),
          8453,
          amount
        )
      )
    ).toEqual(expected("base", usdcBase));
    expect(
      normalize(
        decode(
          abi.encodeFunctionData("unoswap", [
            usdcBase,
            amount,
            minimum,
            dex.xor(direction).or(BigNumber.from(1).shl(252)),
          ]),
          8453
        )
      )
    ).toEqual(expected(usdcBase, "base"));
  });

  it("walks BSC Pancake V1 -> Pancake V2 -> Uniswap V3", () => {
    expect(
      normalize(
        decode(
          abi.encodeFunctionData("unoswap3", [
            usdt,
            amount,
            minimum,
            dexFor(pools[0]),
            dexFor(pools[1]).xor(direction),
            dexFor(pools[3]),
          ])
        )
      )
    ).toEqual(expected(usdt, usdc));
  });

  it("walks Base native input -> V3 -> V2 -> native output", () => {
    expect(
      normalize(
        decode(
          abi.encodeFunctionData("ethUnoswap2", [
            minimum,
            dexFor(pools[5]),
            dexFor(pools[4]).xor(direction).or(BigNumber.from(1).shl(252)),
          ]),
          8453,
          amount
        )
      )
    ).toEqual(expected("base", "base"));
  });

  it("rejects a route with a valid first pool but an unknown last pool", () => {
    expect(
      decode(
        abi.encodeFunctionData("unoswap2", [
          usdt,
          amount,
          minimum,
          dexFor(pools[0]),
          dexFor(pools[3]).xor(direction).add(1),
        ])
      )
    ).toBeNull();
  });

  it.each([3, 4, 5, 6, 7])("rejects unsupported protocol %s", (protocol) => {
    expect(
      decode(
        abi.encodeFunctionData("unoswap", [
          usdt,
          amount,
          minimum,
          dexFor(pools[0]).or(BigNumber.from(protocol).shl(253)),
        ])
      )
    ).toBeNull();
  });

  describe("Base V3 extra fees, incompatible pool rejections, and candidate token derivation", () => {
    const longTail = "0x21caef8a43163eea865baee23b9c2e327696a3bf";
    const pancakeV2LongTailPool = "0x66368157821458adf6875ceba349cfa2b5e69ffc";
    const baseExtraV3Pools = [
      {
        name: "Base Uniswap V3 WETH/USDC fee 200",
        pool: "0x1c450d7d1fd98a0b04e30decfc83497b33a4f608",
      },
      {
        name: "Base Uniswap V3 WETH/USDC fee 300",
        pool: "0x18b497f71122622557e4634c47a05647ff859f47",
      },
      {
        name: "Base Uniswap V3 WETH/USDC fee 400",
        pool: "0x56c8989222ed293e3c4a22628d8bca633ce1eb99",
      },
    ];
    const unsupportedPancakeV3Pools = [
      "0x172fcd41e0913e95784454622d1c3724f546f849",
      "0x36696169c63e42cd08ce11f5deebbcebae652050",
      "0x1401ff943d08a7e098328c1d3a9d388923b115d2",
    ];
    const bakerySwapUsdtUsdcPool = "0x087a49f79cab8cc13f8a44f9d6e0b2487a9d28e3";

    it.each(baseExtraV3Pools)(
      "decodes $name in both directions",
      ({ pool }) => {
        const forwardDex = BigNumber.from(pool)
          .or(BigNumber.from(1).shl(253))
          .or(direction); // wethBase (0x4200...) < usdcBase (0x8335...)
        expect(
          normalize(
            decode(
              abi.encodeFunctionData("ethUnoswap", [minimum, forwardDex]),
              8453,
              amount
            )
          )
        ).toEqual(expected("base", usdcBase));

        const reverseDex = BigNumber.from(pool)
          .or(BigNumber.from(1).shl(253))
          .or(BigNumber.from(1).shl(252));
        expect(
          normalize(
            decode(
              abi.encodeFunctionData("unoswap", [
                usdcBase,
                amount,
                minimum,
                reverseDex,
              ]),
              8453
            )
          )
        ).toEqual(expected(usdcBase, "base"));
      }
    );

    it.each(unsupportedPancakeV3Pools)(
      "rejects unsupported BSC Pancake V3 pool %s",
      (pool) => {
        const forwardDex = BigNumber.from(pool)
          .or(BigNumber.from(1).shl(253))
          .or(direction);
        expect(
          decode(
            abi.encodeFunctionData("unoswap", [
              usdt,
              amount,
              minimum,
              forwardDex,
            ])
          )
        ).toBeNull();
      }
    );

    it("rejects incompatible BSC BakerySwap V2 pool", () => {
      const forwardDex = BigNumber.from(bakerySwapUsdtUsdcPool).or(direction);
      expect(
        decode(
          abi.encodeFunctionData("unoswap", [
            usdt,
            amount,
            minimum,
            forwardDex,
          ])
        )
      ).toBeNull();
    });

    it("resolves a long-tail V2 output token when passed via candidateTokens without bypassing CREATE2", () => {
      const dex = BigNumber.from(pancakeV2LongTailPool); // wbnb -> longTail (token1 -> token0, zeroForOne=0)
      const data = abi.encodeFunctionData("ethUnoswap", [minimum, dex]);
      const tx = {
        chainId: 56,
        data,
        value: amount,
        to: router,
        from: sender,
      };
      // Without candidateTokens, the unlisted long-tail output returns null.
      expect(decodeCalldata(DEX_ENUM.ONEINCH, tx)).toBeNull();
      // With the matching candidate token, CREATE2 proves the pool output.
      expect(
        normalize(
          decodeCalldata(DEX_ENUM.ONEINCH, tx, {
            candidateTokens: [longTail],
          })
        )
      ).toEqual(expected("bsc", longTail));
      // Wrong candidate token or tampered pool or flipped direction must still fail.
      expect(
        decodeCalldata(DEX_ENUM.ONEINCH, tx, {
          candidateTokens: ["0x9999999999999999999999999999999999999999"],
        })
      ).toBeNull();
      expect(
        decodeCalldata(
          DEX_ENUM.ONEINCH,
          {
            ...tx,
            data: abi.encodeFunctionData("ethUnoswap", [minimum, dex.add(1)]),
          },
          { candidateTokens: [longTail] }
        )
      ).toBeNull();
      expect(
        decodeCalldata(
          DEX_ENUM.ONEINCH,
          {
            ...tx,
            data: abi.encodeFunctionData("ethUnoswap", [
              minimum,
              dex.xor(direction),
            ]),
          },
          { candidateTokens: [longTail] }
        )
      ).toBeNull();
    });
  });
});

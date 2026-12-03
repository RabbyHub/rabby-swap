export interface Tx {
  from: string;
  to: string;
  data: string;
  value: string;
  chainId?: number;
  gas?: number;
  gasPrice?: string;
}

export interface TxWithChainId extends Tx {
  chainId: number;
}

export interface DecodeCalldataResult {
  fromToken: string;
  fromTokenAmount: string;
  toToken: string;
  minReceiveToTokenAmount: string;
  toTokenReceiver: string;
}

export interface DecodeCalldataOptions {
  /**
   * 额外候选代币地址（如本次报价的 receiveTokenId / toToken）。
   * 仅作为可信官方工厂 CREATE2 反算的候选，不绕过池子地址校验。
   */
  candidateTokens?: readonly string[];
  /**
   * 解码返回 null 时记录稳定子原因码（只含枚举或 4 字节 selector，不含地址/金额）。
   */
  onNullReason?: (detail: string) => void;
}

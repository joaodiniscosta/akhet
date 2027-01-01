import type { Address, Chain } from './types.ts';

/** Fluid's factory of lending vaults, the same on both networks: https://github.com/Instadapp/fluid-contracts-public */
const FLUID: Address = '0x54B91A0D94cb471F37f949c60F7Fa7935b551D03';

/** Aave's own vaults over the reserves of its version 4: https://github.com/aave-dao/aave-address-book */
const AAVE_VAULTS: Address[] = [
  '0x7320cf22ac095ba2a2e0a652f77efb836c2e751b',
  '0xcb0e7da9c635628f6d4827355aeca75ab8d3560f',
  '0x559cec2c840d9dbb18936afc5e5341d78bfc7cbe',
  '0x45a04ca1a5cbeea4b44356c75edd29b33eb2527a',
  '0x5ec44a70f309854fe04d495cfe1b5da63dd1cc73',
  '0x531e90a2376902de8915789fcc1075e3b0c153e7',
  '0x58c14a5e061c9bc6926c5b853445290f296c2f7b',
  '0xc8a125ae4275a78aadc53b46ca10566bc9b249e0',
  '0xac2435e3c25e8246870d33ce0a26988a46d5db68',
  '0x2226749630775ee20230ad65214fb339087ef30d',
  '0x6d9e2cdd61caf69af99b275704b6e272c41c6718',
  '0x82a9cc4656784e55ef2e78f704028b5e1bfc1732',
  '0x33b41b74366f55327d959fff6d6b6fbc2853dbb1',
  '0x7961f140b570490849db878ae222570ea838799d',
  '0x4e712562fcb5337011398b6c630f55b60641cd5e',
  '0x0a65197b16c5969f92672051c9c9c0c75b369135',
  '0xe69c2045095c8ab3e2a7d77de2328fae5baf797c',
  '0x092508a2eb395cb3861a3fdb65405744d706476f',
  '0x099de2ae0b5122112549dc4bb868edb66631e937',
  '0x90774889c22d2f2adf44da1f04c7c95542590df4',
  '0xdd2eb78bf9e6ac5068b95ad2d451e8c9af10ac81',
  '0x24f8c062e1e0451736c1d6e023510da262a41df4',
  '0x502cd81da6a8f1785eb2eee72713b7388e16a854',
  '0xc94bdd83d2c7655c280655d60954e79e88d4f949',
  '0xa54382db40ec602c0a173a08f9e86ed40f9d4d10',
  '0x80835eb50694ee0e519743f67e5401e6fd300006',
  '0x2087513383330b961a3753b47627bbf149f31c70',
  '0x5ae3d87de89ca6ce501e8317887f71eabed69e18',
  '0xd38098faf52d8e915eded84fbf30f81c17906938',
  '0xfcd3d3c69cd032de0cc78fe529b7447d2fe7f666',
  '0x486415fb1f8b062c89ed548f871cf64304aacb31',
  '0x46c588dd8453ac259c1f6a54b4c9a93c2ac3762d',
  '0x900fd46d565d1ac8995928c0179052ec02a6d0e1',
  '0x7df10b4a01350d2a1d95cfbe7c9207d7210a2663',
  '0xaed7c529bd2878170b61c758dfaa215ac7a4fd07',
  '0xa0e97e45c2f89003730e467bd484fa3eece5b4cf',
  '0x378b4a7c394e22bd562f66eb612165893533c124',
  '0x6493a23874b506d5bb6038ea44ae9cc74cd00849',
];

// Public nodes, free and open to browsers. `batch` is how many calls each one takes per request.
export const CHAINS: Record<1 | 8453, Chain> = {
  1: {
    id: 1,
    slug: 'ethereum',
    name: 'Ethereum',
    nodes: [
      { url: 'https://ethereum-rpc.publicnode.com', batch: 20 },
      { url: 'https://eth.drpc.org', batch: 1 },
      { url: 'https://mainnet.gateway.tenderly.co', batch: 1 },
    ],
    index: 'https://eth.blockscout.com',
    explorer: 'https://etherscan.io',
    oracle: '0x54586bE62E3c3580375aE3723C145253060Ca0C2',
    older: {
      oracle: '0xA50ba011c48153De246E5192C8f9258A2ba79Ca9',
      ether: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
    },
    main: '0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2',
    factories: [
      { at: '0xA1D94F746dEfa1928926b84fB2596c06926C0405', ask: 'isVaultV2', maker: 'Morpho' },
      { at: '0x1897A8997241C1cD4bD0698647e4EB7213535c24', ask: 'isMetaMorpho', maker: 'Morpho' },
      { at: '0xA9c3D3a366466Fa809d1Ae982Fb2c46E5fC41101', ask: 'isMetaMorpho', maker: 'Morpho' },
      { at: '0x29a56a1b8214D9Cf7c5561811750D5cBDb45CC8e', ask: 'isProxy', maker: 'Euler' },
    ],
    lists: [{ at: FLUID, maker: 'Fluid' }],
    vaults: {
      '0xa3931d71877c0e7a3148cb7eb4463524fec27fbd': 'Sky', // sUSDS
      '0x83f20f44975d03b1b09e64809b757c47f942beea': 'Sky', // sDAI
      '0x9d39a5de30e57443bff2a8307a4256c8797a3497': 'Ethena', // sUSDe
      '0x273da948aca9261043fbdb2a857bc255ecc29012': 'Fluid', // fLiteUSD
      ...Object.fromEntries(AAVE_VAULTS.map((at) => [at, 'Aave'])),
    },
    pools: {
      '0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2': 'Aave V3',
      '0x4e033931ad43597d96d6bcc25c280717730b58b1': 'Aave V3 Prime',
      '0x0aa97c284e98396202b6a04024f5e2c65026f3c0': 'Aave V3 EtherFi',
      '0xae05cd22df81871bc7cc2a04becfb516bfe332c8': 'Aave V3 Horizon',
      '0x7d2768de32b0b80b7a3454c06bdac94a69ddc7a9': 'Aave V2',
      '0x7937d4799803fbbe595ed57278bc4ca21f3bffcb': 'Aave V2 AMM',
      '0xc13e21b648a5ee794902342038ff3adab66be987': 'SparkLend',
    },
    // https://github.com/compound-finance/comet/tree/main/deployments
    comets: {
      '0xc3d688b66703497daa19211eedff47f25384cdc3': 'Compound USDC',
      '0x3afdc9bca9213a35503b077a6072f3d0d5ab0840': 'Compound USDT',
      '0xa17581a9e3356d9a858b789d68b4d866e593ae94': 'Compound WETH',
      '0x3d0bb1ccab520a66e607822fc55bc921738fafe3': 'Compound wstETH',
      '0x5d409e56d886231adaf00c8775665ad0f9897b56': 'Compound USDS',
      '0xe85dc543813b8c2cfeaac371517b925a166a9293': 'Compound WBTC',
    },
    // https://github.com/aave-dao/aave-address-book
    spokes: {
      '0x973a023a77420ba610f06b3858ad991df6d85a08': 'Aave V4 Bluechip',
      '0x58131e79531cab1d52301228d1f7b842f26b9649': 'Aave V4 Ethena Correlated',
      '0xba1b3d55d249692b669a164024a838309b7508af': 'Aave V4 Ethena Ecosystem',
      '0xd8b93635b8c6d0ff98cbe90b5988e3f2d1cd9da1': 'Aave V4 Forex',
      '0x65407b940966954b23dfa3caa5c0702bb42984dc': 'Aave V4 Gold',
      '0x7ec68b5695e803e98a21a9a05d744f28b0a7753d': 'Aave V4 Lombard BTC',
      '0x94e7a5dcbe816e498b89ab752661904e2f56c485': 'Aave V4 Main',
      '0xad75ce6354f87f3135ce10621d385d8d1e2562c2': 'Aave V4 PAXG Gold',
      '0x956d8e0a89cfa3744428c4641b5a53b56167a7f9': 'Aave V4 USDG Pendle',
      '0xbf10bdfe177de0336afd7fccf80a904e15386219': 'Aave V4 EtherFi',
      '0x3131fe68c4722e726fe6b2819ed68e514395b9a4': 'Aave V4 Kelp',
      '0xe1900480ac69f0b296841cd01cc37546d92f35cd': 'Aave V4 Lido',
      '0x115af1c2db26cd8eca3f29055e4e424af4edf616': 'Aave V4 PAXG Paxos',
      '0x774b9655413c34809c1f1b16b654465a89ebe989': 'Aave V4 USDG Maple',
      '0x9ebf0c19bf7dfe859820cc09e846114b53814e52': 'Aave V4 Sentora RLUSD Yield',
      '0xbb97b61ad6747d337e5805f2d159d275bb1f0828': 'Aave V4 Sentora OUSD Yield',
      '0xa37e7cdc557f3c7f745fb3f337b6439979662c46': 'Aave V4 Sentora Bluechip',
    },
  },
  8453: {
    id: 8453,
    slug: 'base',
    name: 'Base',
    nodes: [
      { url: 'https://base-rpc.publicnode.com', batch: 20 },
      { url: 'https://mainnet.base.org', batch: 5 },
      { url: 'https://base.drpc.org', batch: 1 },
    ],
    index: 'https://base.blockscout.com',
    explorer: 'https://basescan.org',
    oracle: '0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156',
    main: '0xa238dd80c259a72e81d7e4664a9801593f98d1c5',
    factories: [
      { at: '0x4501125508079A99ebBebCE205DeC9593C2b5857', ask: 'isVaultV2', maker: 'Morpho' },
      { at: '0xFf62A7c278C62eD665133147129245053Bbf5918', ask: 'isMetaMorpho', maker: 'Morpho' },
      { at: '0x7F321498A801A191a93C840750ed637149dDf8D0', ask: 'isProxy', maker: 'Euler' },
    ],
    lists: [{ at: FLUID, maker: 'Fluid' }],
    vaults: { '0x7081ce7eb1282c53cf38ea9b622f6269cb8fefdc': 'Aave' },
    pools: { '0xa238dd80c259a72e81d7e4664a9801593f98d1c5': 'Aave V3' },
    comets: {
      '0xb125e6687d4313864e53df431d5425969c15eb2f': 'Compound USDC',
      '0x9c4ec768c28520b50860ea7a15bd7213a9ff58bf': 'Compound USDbC',
      '0x46e6b214b524310239732d51387075e0e70970bf': 'Compound WETH',
      '0x784efeb622244d2348d4f2522f8860b96fbece89': 'Compound AERO',
      '0x2c776041ccfe903071af44aa147368a9c8eea518': 'Compound USDS',
    },
    spokes: {
      '0x17905db0e4a3514467539956c084180616ae7b8d': 'Aave V4 Mag7',
    },
  },
};
export const MULTICALL: Address = '0xcA11bde05977b3631167028862bE2a173976CA11';

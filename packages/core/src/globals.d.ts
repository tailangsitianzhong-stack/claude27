/** Node 17+ とブラウザの両方にある。core は DOM lib を読まないので最小限だけ宣言する */
declare function structuredClone<T>(value: T): T;

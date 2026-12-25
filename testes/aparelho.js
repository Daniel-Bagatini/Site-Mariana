// Um "celular" de mentira para os testes: cria a chave e assina como uma passkey de verdade.
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";

const sha256 = (dados) => createHash("sha256").update(dados).digest();
const tamanho = (n) => Buffer.from([n >> 8, n & 255]);

export function criarAparelho({ origem, endereco = "localhost", conferiuPessoa = true }) {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const { x, y } = publicKey.export({ format: "jwk" });
  const id = randomBytes(16);
  let contador = 0;

  const dadosDoCliente = (type, challenge) => Buffer.from(JSON.stringify({ type, challenge, origin: origem, crossOrigin: false }));
  function dadosDoAparelho(extra = Buffer.alloc(0)) {
    const marcas = 0x01 | (conferiuPessoa ? 0x04 : 0) | (extra.length ? 0x40 : 0); // presente, digital conferida, traz chave
    const n = Buffer.alloc(4);
    n.writeUInt32BE(contador);
    return Buffer.concat([sha256(endereco), Buffer.from([marcas]), n, extra]);
  }
  const base = { id: id.toString("base64url"), rawId: id.toString("base64url"), type: "public-key", clientExtensionResults: {} };

  return {
    criar(desafio) {
      // Chave pública e envelope no formato CBOR, que o padrão WebAuthn exige
      const chave = Buffer.concat([
        Buffer.from("a5010203262001215820", "hex"), Buffer.from(x, "base64url"),
        Buffer.from("225820", "hex"), Buffer.from(y, "base64url"),
      ]);
      const dados = dadosDoAparelho(Buffer.concat([Buffer.alloc(16), tamanho(id.length), id, chave]));
      const envelope = Buffer.concat([
        Buffer.from([0xa3, 0x63]), Buffer.from("fmt"), Buffer.from([0x64]), Buffer.from("none"),
        Buffer.from([0x67]), Buffer.from("attStmt"), Buffer.from([0xa0, 0x68]), Buffer.from("authData"),
        Buffer.from([0x59]), tamanho(dados.length), dados,
      ]);
      return { ...base, response: {
        clientDataJSON: dadosDoCliente("webauthn.create", desafio).toString("base64url"),
        attestationObject: envelope.toString("base64url"),
      } };
    },
    assinar(desafio) {
      contador++;
      const cliente = dadosDoCliente("webauthn.get", desafio);
      const dados = dadosDoAparelho();
      return { ...base, response: {
        clientDataJSON: cliente.toString("base64url"),
        authenticatorData: dados.toString("base64url"),
        signature: sign("sha256", Buffer.concat([dados, sha256(cliente)]), privateKey).toString("base64url"),
      } };
    },
  };
}

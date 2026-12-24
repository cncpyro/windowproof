import { createServer } from "node:http"
import { readFile } from "node:fs/promises"
import { extname } from "node:path"

const files = new Set(["index.html","src/engine.mjs","src/horizon.mjs","src/batch.mjs","src/app.mjs","src/style.css",
  "assets/mark.svg","assets/DM-Sans-LICENSE.txt","evidence/testnet.json",...[400,500,600,700].map(w=>"assets/dm-"+w+".woff2")])
const types = {".html":"text/html",".mjs":"text/javascript",".css":"text/css",".woff2":"font/woff2",
  ".svg":"image/svg+xml",".json":"application/json",".txt":"text/plain"}
const port=Number(process.env.PORT ?? 4173)
if (!Number.isInteger(port)|| port < 0 || port > 65535) throw Error("Invalid PORT")
const server=createServer(async (req,res)=>{
  const path=req.url.split("?")[0].slice(1)||"index.html"
  if (!["GET","HEAD"].includes(req.method)||!files.has(path)) return res.writeHead(404).end()
  try {
    const data=await readFile(new URL("./"+path,import.meta.url))
    res.writeHead(200,{"Content-Type":types[extname(path)]+"; charset=utf-8","Cache-Control":"no-store",
      "X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer",
      "Content-Security-Policy":"default-src 'self'; connect-src 'self' https://horizon-testnet.stellar.org; frame-ancestors 'none'; base-uri 'none'; object-src 'none'"})
    res.end(data)
  } catch { res.writeHead(500).end("Missing demo resource") }
})
server.on("error",error=>{console.error(error.code==="EADDRINUSE"?"Port busy. Choose a different PORT.":error.message);process.exitCode=1})
server.listen(port,"127.0.0.1",()=>console.log("Windowproof · http://127.0.0.1:"+server.address().port+"/"))

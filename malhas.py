"""Contornos do mapa: estados e municípios, dados públicos do IBGE (API de malhas).

Só precisa rodar de novo se o IBGE mudar os limites:  python malhas.py
Grava dados/mapa/BR.json (estados) e dados/mapa/<UF>.json (municípios de cada estado).
Cada anel é uma lista de inteiros: o primeiro ponto e depois só as diferenças (milésimos de grau).
"""
import json
import time
import urllib.request
from pathlib import Path

UFS = {11: "RO", 12: "AC", 13: "AM", 14: "RR", 15: "PA", 16: "AP", 17: "TO", 21: "MA", 22: "PI", 23: "CE", 24: "RN",
       25: "PB", 26: "PE", 27: "AL", 28: "SE", 29: "BA", 31: "MG", 32: "ES", 33: "RJ", 35: "SP", 41: "PR", 42: "SC",
       43: "RS", 50: "MS", 51: "MT", 52: "GO", 53: "DF"}
API = "https://servicodados.ibge.gov.br/api/v3/malhas/"
PASTA = Path(__file__).parent / "dados" / "mapa"


def baixar(caminho, divisao, qualidade="intermediaria"):
    url = f"{API}{caminho}?formato=application/vnd.geo%2Bjson&qualidade={qualidade}&intrarregiao={divisao}"
    with urllib.request.urlopen(url, timeout=60) as r:
        return json.load(r)["features"]


def aneis(geometria):
    grupos = [geometria["coordinates"]] if geometria["type"] == "Polygon" else geometria["coordinates"]
    saida = []
    for poligono in grupos:
        for anel in poligono:
            pontos, antes = [], (0, 0)
            for lon, lat in anel:
                p = (round(lon * 1000), round(lat * 1000))
                if pontos and p == antes:
                    continue
                pontos += [p[0] - antes[0], p[1] - antes[1]]
                antes = p
            if len(pontos) >= 6:
                saida.append(pontos)
    return saida


def gravar(nome, dados):
    PASTA.mkdir(parents=True, exist_ok=True)
    texto = json.dumps(dados, separators=(",", ":"))
    (PASTA / f"{nome}.json").write_text(texto, encoding="utf-8")
    print(nome, len(dados), "partes,", len(texto) // 1024, "KB")


if __name__ == "__main__":
    gravar("BR", {UFS[int(f["properties"]["codarea"])]: aneis(f["geometry"]) for f in baixar("paises/BR", "UF")})
    for codigo, uf in UFS.items():
        time.sleep(1)
        gravar(uf, [aneis(f["geometry"]) for f in baixar(f"estados/{codigo}", "municipio")])

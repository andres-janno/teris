import xml.etree.ElementTree as ET, sys
NS = "http://agri.ee/avaandmed/Taimekaitsevahendid.xsd"
N = "{" + NS + "}"
KEEP = {"383", "883", "206", "513", "795", "704"}
DROP = {"OhutuslausedHoiatuslaused", "RiskilausedOhulaused", "OhumargidPiktogrammidJaTunnussona", "OhtlikudAinedEtiketil", "VabamuugisOlevadPakendid", "LoaValdajaAadress", "TaimekaitsevahendiTootjaAadress", "TaimekaitsevahendiPakendaja", "PakendiSuurus", "ELKombineeritudNomenklatuur"}
ET.register_namespace("", NS)
root = ET.parse(sys.argv[1]).getroot()
for p in list(root):
    if p.tag == N + "Taimekaitsevahend":
        if p.findtext(N + "RegistreerimiseNumber") not in KEEP:
            root.remove(p)
            continue
        for c in list(p):
            if c.tag.replace(N, "") in DROP: p.remove(c)
        # Kärbi pikad kahjustajate loendid
        for u in p.iter(N + "Kahjustaja"):
            u.text = (u.text or "").split(";")[0]
ET.indent(root, space="  ")
ET.ElementTree(root).write(sys.argv[2], encoding="utf-8", xml_declaration=True)

# NFC tag links · Open Pit Project

Each NFC tag opens its own page: that process on the 3D model with its machines working, its technological schematic in 3D (the view follows the scroll), the team's calculations, and links to the other three tags. The links below are the same as before; the site sends them to the tag's page (`tag.html?tag=…`).

**Base address:** `https://ganbat-unursaikhan.github.io/open-pit-nfc/`
(GitHub account `Ganbat-Unursaikhan`, repository `open-pit-nfc`. If you give the repository another name, replace `open-pit-nfc` in every link below.)

## The 4 tags in the printed NFC rail

The printed model has four pads on the tilted rail at the front. Each pad hides a round 20 mm NTAG213/215 tag in a Ø20.8 mm pocket opened from the bottom.

| Tag | Pad on the model | Component on the 3D model | What opens | URL to write on the tag |
|---|---|---|---|---|
| **1** | Pad 1 · "УХАЖ АЧИХ" (pad centre X 65.1 mm) | East working benches, 0 to −50 m (meshes `east_benches`, `coal_seams`, `nfc_pad_1`) | **Digging and loading.** CAT 6040 face shovel (waste) and CAT 6030 backhoe (coal): bucket capacity, cycle time, hourly to annual output, number of machines, cost per m³, working dimensions | `https://ganbat-unursaikhan.github.io/open-pit-nfc/?tag=dig-load` |
| **2** | Pad 2 · "ДРАГЛАЙН" (X 103.4 mm) | Dragline cut −50 to −112 m and spoil rows (`dragline_cut`, `spoil_rows`, `nfc_pad_2`) | **Dragline stripping.** CAT 8200: strip width, spoil height, dumping radius check, cycle time, output, cost per m³, team cross-section drawing | `https://ganbat-unursaikhan.github.io/open-pit-nfc/?tag=dragline` |
| **3** | Pad 3 · "ТЭЭВЭРЛЭХ" (X 141.6 mm) | Haul roads and ramps with light poles (`haul_roads`, `central_ramp`, `nfc_pad_3`) | **Truck haulage.** CAT 785C chosen from 9 trucks, road speeds, trip time, trucks per excavator, fleet, haulage cost, tyre choice | `https://ganbat-unursaikhan.github.io/open-pit-nfc/?tag=haulage` |
| **4** | Pad 4 · "ОВООЛОХ" (X 179.9 mm) | Internal dump plateaus at −19.8 m and spoil rows (`internal_dump`, `spoil_rows`, `nfc_pad_4`) | **Internal dump.** Dump area per year, truck traffic, dump front, CAT D10 bulldozer pushes | `https://ganbat-unursaikhan.github.io/open-pit-nfc/?tag=dumping` |

## Extra stops (no pad on the print)

The presentation planned 6 tags. If you have spare tags, stick them on the frame or a poster with these links. They are also pins in the app.

| Stop | Component | URL |
|---|---|---|
| A | Coal seams and rock properties (`coal_seams`) | `https://ganbat-unursaikhan.github.io/open-pit-nfc/?tag=coal-seams` |
| B | Central ramp, 13.4 % (`central_ramp`) | `https://ganbat-unursaikhan.github.io/open-pit-nfc/?tag=central-ramp` |
| C | Road maintenance, CAT 16M grader (`haul_roads`) | `https://ganbat-unursaikhan.github.io/open-pit-nfc/?tag=road-upkeep` |
| D | Mine lighting, 30 poles (`light_poles_north`, `light_poles_south`) | `https://ganbat-unursaikhan.github.io/open-pit-nfc/?tag=lighting` |
| — | Whole mine: plan, annual volumes, total cost | `https://ganbat-unursaikhan.github.io/open-pit-nfc/` |

Other forms also work, so a typo on a poster still lands somewhere sensible: `?tag=1` to `?tag=4`, `?tag=nfc-2`, `#dragline`, and `/open-pit-nfc/dragline` (redirected by `404.html`). Write the full links above onto the tags.

## Write the tags

1. Install **NFC Tools** (by wakdev) on an iPhone or Android phone.
2. Open **Write → Add a record → URL/URI**, paste the link (keep `https://`), tap **OK**, then **Write**.
3. Hold the tag against the phone: the top edge of the back on an iPhone, the middle of the back on most Android phones.
4. Check it in the **Read** tab, then hold the phone over the pad on the model.
5. Only after testing, you can lock the tags (**Other → Lock tag**). Locking is permanent.

Notes:
- Each link is about 55 characters; an NTAG213 holds about 130, so every link fits.
- Writing works through the 1–4.2 mm of plastic over the pocket, but it is easier to write the tags before you glue them in. Keep metal (screws, foil) away from the pockets.
- iPhone XS and newer read link tags with the screen on and no app open. On Android, NFC must be switched on.

## Put the site on GitHub Pages

1. Sign in to github.com as **Ganbat-Unursaikhan** and create a new repository named **open-pit-nfc** (Public).
2. Upload the **contents** of the `nfc.web` folder (not the folder itself): on the new repository page choose **uploading an existing file**, drag everything in, and **Commit changes**. Or from Terminal:
   ```bash
   cd ~/Documents/3d.model.op.project/nfc.web
   git init -b main
   git add .
   git commit -m "Open Pit Project NFC web app"
   git remote add origin https://github.com/Ganbat-Unursaikhan/open-pit-nfc.git
   git push -u origin main
   ```
3. In the repository: **Settings → Pages → Build and deployment → Source: Deploy from a branch → Branch: main, folder / (root) → Save**.
4. After about a minute, open `https://ganbat-unursaikhan.github.io/open-pit-nfc/` and every link in the tables above.
5. Write the tags.

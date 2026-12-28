# ReSauce

A Chrome extension that changes how your rider and the sky and weather look in [Shredsauce](https://shredsauce.com/beta/).

This is a fan-made mod. It is not made by or affiliated with Shredsauce, and it doesn't include any game files: your rider is read from the game in your own browser.

## What it does

- **Add 3D models**: put a `.glb`, `.gltf` or `.obj` on your rider (a backpack, a hat, anything), then move, turn and scale it. Every model stays in **My models** with an on/off switch.
- **Replace or hide clothes**: use your own model for any part of the rider, or for the whole rider. Tops and pants bend like the game's own.
- **Things that wrap round the body**: belts go round the waist, and knee pads or armbands bend with the spot they sit on.
- **Bend test**: see your models on a crouching, twisting rider before you ride.
- **Adjust the game's clothes**: hoodie, sleeve and pants length, hood up, and a filler for the gap at the waist.
- **Ski shape**: length, width, rocker and camber, with presets.
- **Wardrobe**: your own pictures as textures for the T-shirt, hoodie, shorts and pants.
- **Weather**: snow, wind, fog and flat light. It changes right away while you ride.
- **Sky**: your own 360° panorama picture as the sky.
- **Game screen**: hide the speed, settings button and chat.
- **Cheat hotkeys**: put the game's own on/off cheats on a key.

Models, clothes, textures, weather and sky only show on your computer. Cheats are different: they change how you ride, so in multiplayer other people may see your rider move in unusual ways.

## Install (Chrome, Edge or Brave on a computer)

1. On the GitHub page, click the green **Code** button, then **Download ZIP**. Unzip it somewhere you'll keep it, like Documents. Don't move or delete the folder later: Chrome runs ReSauce from it.
2. Open `chrome://extensions` and turn on **Developer mode** (top right). Leave it on.
3. Click **Load unpacked** and pick the unzipped folder, the one with `manifest.json` in it.
4. Open https://shredsauce.com/beta/. The **ReSauce** button is at the bottom left.

Chrome may warn you about developer mode extensions when it starts. That is normal for extensions installed this way.

## Using it

1. Click **ReSauce** or press Alt+M.
2. In the **Clothes** tab, click a part of the rider to change it, or add a model.
3. Press **Apply & reload** to see it in the game. The button counts what's waiting and names it, and the **ReSauce** button gets a dot. If nothing is waiting, you don't have to reload. Weather and fog change right away, and so do the game screen switches (after one reload the first time).

### Hotkeys

| Key | What it does |
| --- | --- |
| Alt+M | Open ReSauce |
| Alt+W | Weather on / off |
| Alt+H | Hide or show speed, settings and chat |
| Alt+P | Screenshot without the game's UI, saved to Downloads (while riding a map) |

Keys go by their position on a US keyboard. **Settings** shows the names on yours, and you can change them there.

You can change these in **Settings**, and add keys for the next weather preset and for cheats.

In the **Clothes** tab: `G` move, `R` rotate, `S` scale, `X` `Y` `Z` one axis, `F` focus, `H` hide in view, `1` `3` `7` front, side and top view, `Ctrl+Z` undo, `Ctrl+Y` redo. These can't be changed.

## Sharing

**Settings > Export my mods** saves a file. Your friend opens it with **Import mods**.

- Importing asks first, then replaces what your friend has set up now. **Settings > Undo last import or removal** brings that back.
- The file holds the models, worn designs, sky picture and settings of your current setup, with their file names.

## Updating

The game page shows **ReSauce update available** when there is a new version.

- **Windows**: double-click **Update ReSauce.bat** in the ReSauce folder, wait a minute, then reload the Shredsauce page.
- **Mac, Linux, ChromeOS**: download the ZIP again and copy its files over the ones in your ReSauce folder.

If the version number in ReSauce hasn't changed, press the reload button on ReSauce in `chrome://extensions`, then reload the Shredsauce page.

Updating keeps your mods. They are stored in Chrome, so clearing the site data for shredsauce.com deletes them.

**Settings > Free up space** deletes stored files that nothing uses any more, like models you deleted. Anything in your setup or wardrobe stays.

## Privacy

ReSauce only runs on shredsauce.com. Your models, pictures and settings are not uploaded anywhere. When you open the game it asks GitHub for the newest version number, at most once every three hours. It sends nothing about you or your mods, but GitHub can see your IP address, like any website.

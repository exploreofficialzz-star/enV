# Scene Studio asset conversion report

Source: enV-assets assets-v1.0.0. This report describes the build-time conversion only; raw source files and GLB payloads are intentionally not committed.

## Result

- Audited records: **1325**
- Converted records: **1228**; produced outputs: **1230**; structurally valid outputs: **1230**; invalid: **0**
- Blocked: **97**; conversion errors: **0**; pending: **0**

## Counts by batch

| Batch | Total | Converted | Blocked | Failed | Pending |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 | 100 | 97 | 3 | 0 | 0 |
| 2 | 500 | 500 | 0 | 0 | 0 |
| 3 | 500 | 406 | 94 | 0 | 0 |
| 4 | 225 | 225 | 0 | 0 | 0 |

## Counts by source format

| Format | Total | Converted | Blocked | Failed | Pending |
| --- | ---: | ---: | ---: | ---: | ---: |
| fbx | 578 | 578 | 0 | 0 | 0 |
| gltf | 302 | 205 | 97 | 0 | 0 |
| obj | 445 | 445 | 0 | 0 | 0 |

## Blocked records

The following source records were not converted because their supplied source files are incomplete. No replacement geometry was invented.

- `nature/batch3_0108_cube_dirt_center_tall` — missing external buffer resource: Cube_Dirt_Center_Tall.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0108_cube_dirt_center_tall/Cube_Dirt_Center_Tall.gltf)
- `nature/batch3_0407_anvil` — missing external buffer resource: Anvil.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0407_anvil/Anvil.gltf)
- `nature/batch3_0408_anvil_log` — missing external buffer resource: Anvil_Log.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0408_anvil_log/Anvil_Log.gltf)
- `nature/batch3_0409_axe_bronze` — missing external buffer resource: Axe_Bronze.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0409_axe_bronze/Axe_Bronze.gltf)
- `nature/batch3_0410_bag` — missing external buffer resource: Bag.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0410_bag/Bag.gltf)
- `nature/batch3_0411_banner_1` — missing external buffer resource: Banner_1.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0411_banner_1/Banner_1.gltf)
- `nature/batch3_0412_banner_1_cloth` — missing external buffer resource: Banner_1_Cloth.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0412_banner_1_cloth/Banner_1_Cloth.gltf)
- `nature/batch3_0413_banner_2` — missing external buffer resource: Banner_2.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0413_banner_2/Banner_2.gltf)
- `nature/batch3_0414_banner_2_cloth` — missing external buffer resource: Banner_2_Cloth.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0414_banner_2_cloth/Banner_2_Cloth.gltf)
- `nature/batch3_0415_barrel` — missing external buffer resource: Barrel.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0415_barrel/Barrel.gltf)
- `nature/batch3_0416_barrel_apples` — missing external buffer resource: Barrel_Apples.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0416_barrel_apples/Barrel_Apples.gltf)
- `nature/batch3_0417_barrel_holder` — missing external buffer resource: Barrel_Holder.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0417_barrel_holder/Barrel_Holder.gltf)
- `nature/batch3_0418_bed_twin1` — missing external buffer resource: Bed_Twin1.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0418_bed_twin1/Bed_Twin1.gltf)
- `nature/batch3_0419_bed_twin2` — missing external buffer resource: Bed_Twin2.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0419_bed_twin2/Bed_Twin2.gltf)
- `nature/batch3_0420_bench` — missing external buffer resource: Bench.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0420_bench/Bench.gltf)
- `nature/batch3_0421_bookgroup_medium_1` — missing external buffer resource: BookGroup_Medium_1.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0421_bookgroup_medium_1/BookGroup_Medium_1.gltf)
- `nature/batch3_0422_bookgroup_medium_2` — missing external buffer resource: BookGroup_Medium_2.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0422_bookgroup_medium_2/BookGroup_Medium_2.gltf)
- `nature/batch3_0423_bookgroup_medium_3` — missing external buffer resource: BookGroup_Medium_3.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0423_bookgroup_medium_3/BookGroup_Medium_3.gltf)
- `nature/batch3_0424_bookgroup_small_1` — missing external buffer resource: BookGroup_Small_1.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0424_bookgroup_small_1/BookGroup_Small_1.gltf)
- `nature/batch3_0425_bookgroup_small_2` — missing external buffer resource: BookGroup_Small_2.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0425_bookgroup_small_2/BookGroup_Small_2.gltf)
- `nature/batch3_0426_bookgroup_small_3` — missing external buffer resource: BookGroup_Small_3.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0426_bookgroup_small_3/BookGroup_Small_3.gltf)
- `nature/batch3_0427_bookstand` — missing external buffer resource: BookStand.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0427_bookstand/BookStand.gltf)
- `nature/batch3_0428_book_5` — missing external buffer resource: Book_5.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0428_book_5/Book_5.gltf)
- `nature/batch3_0429_book_7` — missing external buffer resource: Book_7.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0429_book_7/Book_7.gltf)
- `nature/batch3_0430_book_simplified_single` — missing external buffer resource: Book_Simplified_Single.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0430_book_simplified_single/Book_Simplified_Single.gltf)
- `nature/batch3_0431_book_stack_1` — missing external buffer resource: Book_Stack_1.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0431_book_stack_1/Book_Stack_1.gltf)
- `nature/batch3_0432_book_stack_2` — missing external buffer resource: Book_Stack_2.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0432_book_stack_2/Book_Stack_2.gltf)
- `nature/batch3_0433_bookcase_2` — missing external buffer resource: Bookcase_2.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0433_bookcase_2/Bookcase_2.gltf)
- `nature/batch3_0434_bottle_1` — missing external buffer resource: Bottle_1.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0434_bottle_1/Bottle_1.gltf)
- `nature/batch3_0435_bucket_metal` — missing external buffer resource: Bucket_Metal.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0435_bucket_metal/Bucket_Metal.gltf)
- `nature/batch3_0436_bucket_wooden_1` — missing external buffer resource: Bucket_Wooden_1.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0436_bucket_wooden_1/Bucket_Wooden_1.gltf)
- `nature/batch3_0437_cabinet` — missing external buffer resource: Cabinet.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0437_cabinet/Cabinet.gltf)
- `nature/batch3_0438_cage_small` — missing external buffer resource: Cage_Small.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0438_cage_small/Cage_Small.gltf)
- `nature/batch3_0439_candlestick` — missing external buffer resource: CandleStick.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0439_candlestick/CandleStick.gltf)
- `nature/batch3_0440_candlestick_stand` — missing external buffer resource: CandleStick_Stand.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0440_candlestick_stand/CandleStick_Stand.gltf)
- `nature/batch3_0441_candlestick_triple` — missing external buffer resource: CandleStick_Triple.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0441_candlestick_triple/CandleStick_Triple.gltf)
- `nature/batch3_0442_candle_1` — missing external buffer resource: Candle_1.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0442_candle_1/Candle_1.gltf)
- `nature/batch3_0443_candle_2` — missing external buffer resource: Candle_2.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0443_candle_2/Candle_2.gltf)
- `nature/batch3_0444_carrot` — missing external buffer resource: Carrot.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0444_carrot/Carrot.gltf)
- `nature/batch3_0445_cauldron` — missing external buffer resource: Cauldron.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0445_cauldron/Cauldron.gltf)
- `nature/batch3_0446_chain_coil` — missing external buffer resource: Chain_Coil.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0446_chain_coil/Chain_Coil.gltf)
- `nature/batch3_0447_chair_1` — missing external buffer resource: Chair_1.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0447_chair_1/Chair_1.gltf)
- `nature/batch3_0448_chalice` — missing external buffer resource: Chalice.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0448_chalice/Chalice.gltf)
- `nature/batch3_0449_chandelier` — missing external buffer resource: Chandelier.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0449_chandelier/Chandelier.gltf)
- `nature/batch3_0450_chest_wood` — missing external buffer resource: Chest_Wood.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0450_chest_wood/Chest_Wood.gltf)
- `nature/batch3_0451_coin_pile` — missing external buffer resource: Coin_Pile.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0451_coin_pile/Coin_Pile.gltf)
- `nature/batch3_0452_coin_pile_2` — missing external buffer resource: Coin_Pile_2.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0452_coin_pile_2/Coin_Pile_2.gltf)
- `nature/batch3_0453_crate_metal` — missing external buffer resource: Crate_Metal.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0453_crate_metal/Crate_Metal.gltf)
- `nature/batch3_0454_crate_wooden` — missing external buffer resource: Crate_Wooden.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0454_crate_wooden/Crate_Wooden.gltf)
- `nature/batch3_0455_dummy` — missing external buffer resource: Dummy.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0455_dummy/Dummy.gltf)
- `nature/batch3_0456_farmcrate_apple` — missing external buffer resource: FarmCrate_Apple.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0456_farmcrate_apple/FarmCrate_Apple.gltf)
- `nature/batch3_0457_farmcrate_carrot` — missing external buffer resource: FarmCrate_Carrot.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0457_farmcrate_carrot/FarmCrate_Carrot.gltf)
- `nature/batch3_0458_farmcrate_empty` — missing external buffer resource: FarmCrate_Empty.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0458_farmcrate_empty/FarmCrate_Empty.gltf)
- `nature/batch3_0459_key_gold` — missing external buffer resource: Key_Gold.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0459_key_gold/Key_Gold.gltf)
- `nature/batch3_0460_key_metal` — missing external buffer resource: Key_Metal.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0460_key_metal/Key_Metal.gltf)
- `nature/batch3_0461_lantern_wall` — missing external buffer resource: Lantern_Wall.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0461_lantern_wall/Lantern_Wall.gltf)
- `nature/batch3_0462_mug` — missing external buffer resource: Mug.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0462_mug/Mug.gltf)
- `nature/batch3_0463_nightstand_shelf` — missing external buffer resource: Nightstand_Shelf.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0463_nightstand_shelf/Nightstand_Shelf.gltf)
- `nature/batch3_0464_peg_rack` — missing external buffer resource: Peg_Rack.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0464_peg_rack/Peg_Rack.gltf)
- `nature/batch3_0465_pickaxe_bronze` — missing external buffer resource: Pickaxe_Bronze.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0465_pickaxe_bronze/Pickaxe_Bronze.gltf)
- `nature/batch3_0466_pot_1` — missing external buffer resource: Pot_1.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0466_pot_1/Pot_1.gltf)
- `nature/batch3_0467_pot_1_lid` — missing external buffer resource: Pot_1_Lid.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0467_pot_1_lid/Pot_1_Lid.gltf)
- `nature/batch3_0468_potion_1` — missing external buffer resource: Potion_1.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0468_potion_1/Potion_1.gltf)
- `nature/batch3_0469_potion_2` — missing external buffer resource: Potion_2.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0469_potion_2/Potion_2.gltf)
- `nature/batch3_0470_potion_4` — missing external buffer resource: Potion_4.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0470_potion_4/Potion_4.gltf)
- `nature/batch3_0471_pouch_large` — missing external buffer resource: Pouch_Large.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0471_pouch_large/Pouch_Large.gltf)
- `nature/batch3_0472_rope_1` — missing external buffer resource: Rope_1.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0472_rope_1/Rope_1.gltf)
- `nature/batch3_0473_rope_2` — missing external buffer resource: Rope_2.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0473_rope_2/Rope_2.gltf)
- `nature/batch3_0474_rope_3` — missing external buffer resource: Rope_3.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0474_rope_3/Rope_3.gltf)
- `nature/batch3_0475_scroll_1` — missing external buffer resource: Scroll_1.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0475_scroll_1/Scroll_1.gltf)
- `nature/batch3_0476_scroll_2` — missing external buffer resource: Scroll_2.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0476_scroll_2/Scroll_2.gltf)
- `nature/batch3_0477_shelf_arch` — missing external buffer resource: Shelf_Arch.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0477_shelf_arch/Shelf_Arch.gltf)
- `nature/batch3_0478_shelf_simple` — missing external buffer resource: Shelf_Simple.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0478_shelf_simple/Shelf_Simple.gltf)
- `nature/batch3_0479_shelf_small_bottles` — missing external buffer resource: Shelf_Small_Bottles.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0479_shelf_small_bottles/Shelf_Small_Bottles.gltf)
- `nature/batch3_0480_shield_wooden` — missing external buffer resource: Shield_Wooden.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0480_shield_wooden/Shield_Wooden.gltf)
- `nature/batch3_0481_smallbottle` — missing external buffer resource: SmallBottle.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0481_smallbottle/SmallBottle.gltf)
- `nature/batch3_0482_smallbottles_1` — missing external buffer resource: SmallBottles_1.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0482_smallbottles_1/SmallBottles_1.gltf)
- `nature/batch3_0483_stall_cart_empty` — missing external buffer resource: Stall_Cart_Empty.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0483_stall_cart_empty/Stall_Cart_Empty.gltf)
- `nature/batch3_0484_stall_empty` — missing external buffer resource: Stall_Empty.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0484_stall_empty/Stall_Empty.gltf)
- `nature/batch3_0485_stool` — missing external buffer resource: Stool.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0485_stool/Stool.gltf)
- `nature/batch3_0486_sword_bronze` — missing external buffer resource: Sword_Bronze.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0486_sword_bronze/Sword_Bronze.gltf)
- `nature/batch3_0487_table_fork` — missing external buffer resource: Table_Fork.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0487_table_fork/Table_Fork.gltf)
- `nature/batch3_0488_table_knife` — missing external buffer resource: Table_Knife.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0488_table_knife/Table_Knife.gltf)
- `nature/batch3_0489_table_large` — missing external buffer resource: Table_Large.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0489_table_large/Table_Large.gltf)
- `nature/batch3_0490_table_plate` — missing external buffer resource: Table_Plate.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0490_table_plate/Table_Plate.gltf)
- `nature/batch3_0491_table_spoon` — missing external buffer resource: Table_Spoon.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0491_table_spoon/Table_Spoon.gltf)
- `nature/batch3_0492_torch_metal` — missing external buffer resource: Torch_Metal.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0492_torch_metal/Torch_Metal.gltf)
- `nature/batch3_0493_vase_2` — missing external buffer resource: Vase_2.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0493_vase_2/Vase_2.gltf)
- `nature/batch3_0494_vase_4` — missing external buffer resource: Vase_4.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0494_vase_4/Vase_4.gltf)
- `nature/batch3_0495_vase_rubble_medium` — missing external buffer resource: Vase_Rubble_Medium.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0495_vase_rubble_medium/Vase_Rubble_Medium.gltf)
- `nature/batch3_0496_weaponstand` — missing external buffer resource: WeaponStand.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0496_weaponstand/WeaponStand.gltf)
- `nature/batch3_0497_whetstone` — missing external buffer resource: Whetstone.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0497_whetstone/Whetstone.gltf)
- `nature/batch3_0498_workbench` — missing external buffer resource: Workbench.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0498_workbench/Workbench.gltf)
- `nature/batch3_0499_workbench_drawers` — missing external buffer resource: Workbench_Drawers.bin (training/data/env-assets/package/scene_studio_audited_library/batch3/nature-0499_workbench_drawers/Workbench_Drawers.gltf)
- `nature/polyhaven_nature-007_coast_land_rocks_02` — truncated external buffer: coast_land_rocks_02.bin (8388608 of 36700376 bytes) (training/data/env-assets/package/scene_studio_audited_library/batch1/nature-polyhaven-007_nature-007_coast_land_rocks_02/coast_land_rocks_02_1k.gltf)
- `people/human_01` — missing external image resource: T_Hair_1_Normal_png.png (training/data/env-assets/package/scene_studio_audited_library/batch1/people-human-01/Superhero_Male_FullBody.gltf)
- `people/human_02` — missing external image resource: T_Eye_Normal_png.png (training/data/env-assets/package/scene_studio_audited_library/batch1/people-human-02/Superhero_Female_FullBody.gltf)

## Validation

Every produced GLB was checked with `src/lib/scene-studio/glb-inspect.ts` for GLB 2.0 structure, embedded resources, unsupported required extensions, and mesh presence.

All produced GLBs passed the structural validator.

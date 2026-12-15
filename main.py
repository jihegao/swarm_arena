import argparse
import random
import sys
import pygame
from config import SCREEN_WIDTH, SCREEN_HEIGHT, FPS, FULLSCREEN, SIDEBAR_WIDTH
from world import World
from renderer import Renderer
from creature_loader import load_creatures


def main():
    parser = argparse.ArgumentParser(description="Watch a local Swarm Arena match.")
    parser.add_argument("--windowed", action="store_true", help="Run in a window.")
    parser.add_argument("--seed", type=int, help="Reuse a starting layout for comparisons.")
    args = parser.parse_args()
    pygame.init()

    output = None
    if FULLSCREEN and not args.windowed:
        info = pygame.display.Info()
        sw = info.current_w
        sh = info.current_h
        screen = pygame.display.set_mode((sw, sh), pygame.FULLSCREEN)
    else:
        sw = SCREEN_WIDTH
        sh = SCREEN_HEIGHT
        # Keep the same 1660 × 1080 world as the headless and classroom games.
        info = pygame.display.Info()
        scale = min(1, info.current_w * 0.94 / sw, info.current_h * 0.86 / sh)
        if 0 < scale < 1:
            output = pygame.display.set_mode((round(sw * scale), round(sh * scale)))
            screen = pygame.Surface((sw, sh)).convert()
        else:
            screen = pygame.display.set_mode((sw, sh))

    pygame.display.set_caption("Competitive Survival")

    world_w = sw - SIDEBAR_WIDTH
    world_h = sh

    def create_world():
        if args.seed is not None:
            random.seed(args.seed)
        creature_classes = load_creatures()
        if not creature_classes:
            print("No creature classes found in creatures/ directory!")
            sys.exit(1)
        w = World(world_w, world_h)
        w.spawn_creatures(creature_classes)
        return w

    world = create_world()
    renderer = Renderer(screen, sidebar_width=SIDEBAR_WIDTH, output=output)
    paused = False
    clock = pygame.time.Clock()

    while True:
        for event in pygame.event.get():
            if event.type == pygame.QUIT:
                pygame.quit()
                sys.exit()
            elif event.type == pygame.KEYDOWN:
                if event.key == pygame.K_ESCAPE:
                    pygame.quit()
                    sys.exit()
                elif event.key == pygame.K_SPACE:
                    paused = not paused
                elif event.key == pygame.K_r:
                    from creature import Creature
                    from food import Food
                    Creature._next_id = 0
                    Food._next_id = 0
                    world = create_world()
                    paused = False

        if not paused:
            world.update()

        renderer.render(world)
        clock.tick(FPS)


if __name__ == "__main__":
    main()

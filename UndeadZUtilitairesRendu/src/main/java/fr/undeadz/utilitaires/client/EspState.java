package fr.undeadz.utilitaires.client;

import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.LivingEntity;
import net.minecraft.world.entity.animal.Animal;
import net.minecraft.world.entity.item.ItemEntity;
import net.minecraft.world.entity.monster.Monster;
import net.minecraft.world.entity.player.Player;
import net.minecraft.world.phys.Vec3;
import org.joml.Matrix4f;

import java.util.ArrayList;
import java.util.List;

public final class EspState {
    public static volatile boolean ENABLED = false;
    public static final double MAX_DIST    = 128.0;
    public static final double MAX_DIST_SQ = MAX_DIST * MAX_DIST;

    public static final Frame FRAME = new Frame();

    private EspState() {}

    public record Target(double minX, double minY, double minZ,
                         double maxX, double maxY, double maxZ,
                         int color) {}

    public static final class Frame {
        public Matrix4f projection = new Matrix4f();
        public Matrix4f pose       = new Matrix4f();
        public Vec3 camPos         = Vec3.ZERO;
        public int screenW         = 0;
        public int screenH         = 0;
        public double guiScale     = 1.0;
        public List<Target> boxes  = new ArrayList<>();

        public void clear() {
            boxes = List.of();
        }
    }

    public static int colorFor(Entity e) {
        if (e instanceof Player)      return 0xFFFF2E72; // rose - joueurs
        if (e instanceof Monster)     return 0xFFFF4D2E; // rouge - hostiles
        if (e instanceof Animal)      return 0xFF4DFF6A; // vert - passifs
        if (e instanceof LivingEntity) return 0xFFFFD84D; // jaune - vivants autres
        if (e instanceof ItemEntity)  return 0xFF4DD4FF; // cyan - loot
        return 0xFFCCCCCC;
    }
}

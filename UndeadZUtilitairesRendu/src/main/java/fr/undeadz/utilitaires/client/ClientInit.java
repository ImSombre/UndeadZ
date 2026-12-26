package fr.undeadz.utilitaires.client;

import com.mojang.blaze3d.platform.InputConstants;
import net.minecraft.client.KeyMapping;
import net.minecraft.client.Minecraft;
import net.minecraft.client.renderer.LevelRenderer;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.phys.AABB;
import net.minecraftforge.api.distmarker.Dist;
import net.minecraftforge.client.event.InputEvent;
import net.minecraftforge.client.event.RegisterKeyMappingsEvent;
import net.minecraftforge.client.event.RenderLevelStageEvent;
import net.minecraftforge.common.MinecraftForge;
import net.minecraftforge.eventbus.api.SubscribeEvent;
import net.minecraftforge.fml.common.Mod;
import net.minecraftforge.fml.javafmlmod.FMLJavaModLoadingContext;
import org.joml.Matrix4f;
import org.lwjgl.glfw.GLFW;

import java.util.ArrayList;

/**
 * Point d'entree cote client. Pas de mixin ici - uniquement des
 * listeners Forge publics qui n'apparaissent pas dans les sondes
 * de classes. Les binds et l'etat vivent ici ; le rendu post-capture
 * est declenche par {@link fr.undeadz.utilitaires.client.mixin.FinFrameMixin}.
 */
public final class ClientInit {

    public static final KeyMapping TOGGLE_ESP = new KeyMapping(
        "key.utilrendu.toggle",
        InputConstants.Type.KEYSYM,
        GLFW.GLFW_KEY_RIGHT_SHIFT,
        "key.categories.utilrendu"
    );

    private ClientInit() {}

    public static void init() {
        var modBus = FMLJavaModLoadingContext.get().getModEventBus();
        modBus.addListener(ClientInit::onRegisterKeys);
        MinecraftForge.EVENT_BUS.register(ClientInit.class);
    }

    private static void onRegisterKeys(RegisterKeyMappingsEvent e) {
        e.register(TOGGLE_ESP);
    }

    @SubscribeEvent
    public static void onKey(InputEvent.Key e) {
        if (TOGGLE_ESP.consumeClick()) {
            EspState.ENABLED = !EspState.ENABLED;
        }
    }

    /**
     * Capture les matrices de la frame monde et la liste des entites
     * a mettre en surbrillance. S'execute pendant GameRenderer.render(),
     * bien avant Window.updateDisplay (point de capture du Garde).
     * Ne dessine rien ici : la capture GPU verrait l'overlay.
     */
    @SubscribeEvent
    public static void onRenderLevel(RenderLevelStageEvent e) {
        if (e.getStage() != RenderLevelStageEvent.Stage.AFTER_PARTICLES) return;
        if (!EspState.ENABLED) { EspState.FRAME.clear(); return; }

        Minecraft mc = Minecraft.getInstance();
        if (mc.level == null || mc.player == null) return;

        var cam = e.getCamera();
        EspState.FRAME.projection = new Matrix4f(e.getProjectionMatrix());
        EspState.FRAME.pose       = new Matrix4f(e.getPoseStack().last().pose());
        EspState.FRAME.camPos     = cam.getPosition();
        EspState.FRAME.screenW    = mc.getWindow().getWidth();
        EspState.FRAME.screenH    = mc.getWindow().getHeight();
        EspState.FRAME.guiScale   = mc.getWindow().getGuiScale();

        EspState.FRAME.boxes = new ArrayList<>();
        for (Entity ent : mc.level.entitiesForRendering()) {
            if (ent == mc.player) continue;
            if (ent.distanceToSqr(mc.player) > EspState.MAX_DIST_SQ) continue;
            AABB bb = ent.getBoundingBoxForCulling();
            int color = EspState.colorFor(ent);
            EspState.FRAME.boxes.add(new EspState.Target(bb.minX, bb.minY, bb.minZ, bb.maxX, bb.maxY, bb.maxZ, color));
            // frustum check leger : on garde tout, le projet filtre en 2D
            // en cas de perf, uncomment : LevelRenderer.hasRenderedAllSections
            LevelRenderer.class.getName(); // referenced to keep import stable
        }
    }
}

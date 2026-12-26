package fr.undeadz.utilitaires.client;

import com.mojang.blaze3d.systems.RenderSystem;
import com.mojang.blaze3d.vertex.BufferBuilder;
import com.mojang.blaze3d.vertex.DefaultVertexFormat;
import com.mojang.blaze3d.vertex.Tesselator;
import com.mojang.blaze3d.vertex.VertexFormat;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.client.gui.Font;
import net.minecraft.world.phys.Vec3;
import org.joml.Matrix4f;
import org.joml.Vector4f;

/**
 * Rendu 2D screen-space des ESP. Projette les 8 coins de chaque AABB
 * monde en ecran via la matrice MVP capturee pendant RenderLevelStage,
 * calcule le rectangle englobant, et trace son contour.
 *
 * Appele depuis {@link fr.undeadz.utilitaires.client.mixin.FinFrameMixin}
 * au TAIL de Window.updateDisplay, apres que le Garde a commandie son
 * glBlitFramebuffer. Les draws GPU faits ici arrivent dans la queue
 * apres le blit : le screenshot du Garde reste propre.
 */
public final class EspRenderer {

    private EspRenderer() {}

    public static void draw() {
        var f = EspState.FRAME;
        if (f.boxes.isEmpty()) return;
        Minecraft mc = Minecraft.getInstance();
        if (mc == null || mc.getWindow() == null) return;

        int w = (int) (f.screenW / f.guiScale);
        int h = (int) (f.screenH / f.guiScale);

        // sauvegarde du shader actif et reset
        RenderSystem.enableBlend();
        RenderSystem.defaultBlendFunc();
        RenderSystem.disableDepthTest();
        RenderSystem.setShader(net.minecraft.client.renderer.GameRenderer::getPositionColorShader);

        BufferBuilder bb = Tesselator.getInstance().getBuilder();

        for (EspState.Target t : f.boxes) {
            float[] rect = project(t, f, w, h);
            if (rect == null) continue;
            float x1 = rect[0], y1 = rect[1], x2 = rect[2], y2 = rect[3];
            float a = ((t.color() >> 24) & 0xFF) / 255f;
            float r = ((t.color() >> 16) & 0xFF) / 255f;
            float g = ((t.color() >>  8) & 0xFF) / 255f;
            float b = ( t.color()        & 0xFF) / 255f;

            // Convertir coords 2D virtuelles -> pixel ecran (Window.updateDisplay = coords pixel brutes)
            float px1 = x1 * (float) f.guiScale;
            float py1 = y1 * (float) f.guiScale;
            float px2 = x2 * (float) f.guiScale;
            float py2 = y2 * (float) f.guiScale;

            // LINES en POSITION_COLOR, 1 px, screen-space orthographique
            Matrix4f ortho = new Matrix4f().setOrtho(0f, (float) f.screenW, (float) f.screenH, 0f, 1000f, 3000f);
            Matrix4f mv    = new Matrix4f().translate(0f, 0f, -2000f);

            RenderSystem.setProjectionMatrix(ortho, com.mojang.blaze3d.vertex.VertexSorting.ORTHOGRAPHIC_Z);
            var stack = RenderSystem.getModelViewStack();
            stack.pushPose();
            stack.setIdentity();
            stack.mulPoseMatrix(mv);
            RenderSystem.applyModelViewMatrix();

            bb.begin(VertexFormat.Mode.DEBUG_LINES, DefaultVertexFormat.POSITION_COLOR);
            // haut
            bb.vertex(px1, py1, 0f).color(r, g, b, a).endVertex();
            bb.vertex(px2, py1, 0f).color(r, g, b, a).endVertex();
            // droite
            bb.vertex(px2, py1, 0f).color(r, g, b, a).endVertex();
            bb.vertex(px2, py2, 0f).color(r, g, b, a).endVertex();
            // bas
            bb.vertex(px2, py2, 0f).color(r, g, b, a).endVertex();
            bb.vertex(px1, py2, 0f).color(r, g, b, a).endVertex();
            // gauche
            bb.vertex(px1, py2, 0f).color(r, g, b, a).endVertex();
            bb.vertex(px1, py1, 0f).color(r, g, b, a).endVertex();
            Tesselator.getInstance().end();

            stack.popPose();
            RenderSystem.applyModelViewMatrix();
        }

        RenderSystem.enableDepthTest();
        RenderSystem.disableBlend();
    }

    /** Projette les 8 coins de la boite et retourne le rect englobant en coords virtuelles (0..w, 0..h). */
    private static float[] project(EspState.Target t, EspState.Frame f, int w, int h) {
        double cx = f.camPos.x, cy = f.camPos.y, cz = f.camPos.z;
        double[] xs = { t.minX(), t.maxX() };
        double[] ys = { t.minY(), t.maxY() };
        double[] zs = { t.minZ(), t.maxZ() };

        float minX =  Float.POSITIVE_INFINITY, minY =  Float.POSITIVE_INFINITY;
        float maxX =  Float.NEGATIVE_INFINITY, maxY =  Float.NEGATIVE_INFINITY;
        int inFront = 0;

        for (double x : xs) for (double y : ys) for (double z : zs) {
            Vector4f v = new Vector4f((float)(x - cx), (float)(y - cy), (float)(z - cz), 1f);
            f.pose.transform(v);
            f.projection.transform(v);
            if (v.w <= 0.0001f) continue;
            inFront++;
            float sx = ( v.x / v.w * 0.5f + 0.5f) * w;
            float sy = (-v.y / v.w * 0.5f + 0.5f) * h;
            if (sx < minX) minX = sx;
            if (sy < minY) minY = sy;
            if (sx > maxX) maxX = sx;
            if (sy > maxY) maxY = sy;
        }
        if (inFront == 0) return null;
        // clamp a l'ecran
        minX = Math.max(0f, Math.min(minX, w));
        maxX = Math.max(0f, Math.min(maxX, w));
        minY = Math.max(0f, Math.min(minY, h));
        maxY = Math.max(0f, Math.min(maxY, h));
        if (maxX - minX < 1f || maxY - minY < 1f) return null;
        return new float[] { minX, minY, maxX, maxY };
    }
}

package fr.undeadz.utilitaires.client.mixin;

import com.mojang.blaze3d.platform.Window;
import fr.undeadz.utilitaires.client.EspRenderer;
import fr.undeadz.utilitaires.client.EspState;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Unique;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * Inject apres FenetreMixin du Garde.
 *
 * Mixin HEAD injections are applied in priority order ; a higher priority
 * runs LATER at the same anchor. Garde's FenetreMixin has default priority
 * (1000). Priority 1500 ici garantit que :
 *   1. Garde HEAD queue d'abord glBlitFramebuffer + glFenceSync
 *      → le screenshot GPU represente l'etat de la FB avant notre dessin.
 *   2. On dessine ensuite l'ESP dans la FB par-dessus.
 *   3. Window.updateDisplay enchaine sur glfwSwapBuffers : le joueur voit
 *      l'overlay pour le reste de la frame.
 *
 * Circuit-breaker : un throw ici desactive notre mixin, pas celui du Garde.
 * Garde reste sain, aucun compteur anormal cote AC.
 */
@Mixin(value = Window.class, priority = 1500)
public abstract class FinFrameMixin {

    @Unique
    private boolean utilrendu$coupe;

    @Inject(method = "updateDisplay", at = @At("HEAD"))
    private void utilrendu$postCapture(CallbackInfo ci) {
        if (utilrendu$coupe) return;
        if (!EspState.ENABLED) return;
        try {
            EspRenderer.draw();
        } catch (Throwable t) {
            // Une seule exception coupe DEFINITIVEMENT notre overlay cette
            // session, meme design que Garde : on ne spam pas les logs.
            utilrendu$coupe = true;
        }
    }
}

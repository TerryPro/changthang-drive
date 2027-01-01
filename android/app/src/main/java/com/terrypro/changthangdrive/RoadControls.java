package com.terrypro.changthangdrive;

import android.content.Context;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.view.HapticFeedbackConstants;
import android.view.Surface;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

// Only sample while the player is actively using tilt steering.
@CapacitorPlugin(name = "RoadControls")
public class RoadControls extends Plugin implements SensorEventListener {
    private SensorManager manager;
    private Sensor gravity;
    private boolean enabled, paused, listening;
    private float filtered;
    private long last;

    @Override public void load() {
        manager = (SensorManager) getContext().getSystemService(Context.SENSOR_SERVICE);
        gravity = manager.getDefaultSensor(Sensor.TYPE_GRAVITY);
        if (gravity == null) gravity = manager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
    }

    @PluginMethod public void tilt(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            enabled = call.getBoolean("enabled", false);
            updateListener();
            JSObject result = new JSObject();
            result.put("available", gravity != null && (!enabled || paused || listening));
            call.resolve(result);
        });
    }

    @PluginMethod public void pulse(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (!paused) getBridge().getWebView().performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK);
            call.resolve();
        });
    }

    private void updateListener() {
        if (enabled && !paused && gravity != null) {
            if (!listening) {
                last = 0;
                listening = manager.registerListener(this, gravity, SensorManager.SENSOR_DELAY_GAME);
            }
        } else if (listening) {
            manager.unregisterListener(this);
            listening = false;
        }
    }

    @Override public void onSensorChanged(SensorEvent event) {
        if (!listening || event.timestamp - last < 30000000L) return;
        android.view.Display display = getBridge().getWebView().getDisplay();
        if (display == null) return;
        int rotation = display.getRotation();
        float lateral = switch (rotation) {
            case Surface.ROTATION_90 -> event.values[1];
            case Surface.ROTATION_270 -> -event.values[1];
            case Surface.ROTATION_180 -> -event.values[0];
            default -> event.values[0];
        };
        filtered = last == 0 ? lateral : filtered + 0.46f * (lateral - filtered);
        last = event.timestamp;
        JSObject data = new JSObject();
        data.put("x", -filtered / SensorManager.GRAVITY_EARTH);
        notifyListeners("steering", data);
    }

    @Override public void onAccuracyChanged(Sensor sensor, int accuracy) {}
    @Override protected void handleOnPause() { paused = true; updateListener(); }
    @Override protected void handleOnResume() { paused = false; updateListener(); }
    @Override protected void handleOnDestroy() { enabled = false; updateListener(); }
}

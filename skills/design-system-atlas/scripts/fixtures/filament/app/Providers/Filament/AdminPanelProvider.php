<?php

namespace App\Providers\Filament;

use Filament\Panel;
use Filament\PanelProvider;
use Filament\Support\Colors\Color;

class AdminPanelProvider extends PanelProvider
{
    public function panel(Panel $panel): Panel
    {
        return $panel
            ->default()
            ->id('admin')
            ->path('admin')
            ->colors([
                'primary' => Color::Amber,
                'danger' => Color::hex('#e11d48'),
                'info' => Color::rgb('rgb(14, 165, 233)'),
                'gray' => Color::Slate,
            ]);
    }
}

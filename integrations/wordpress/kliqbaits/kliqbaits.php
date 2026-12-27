<?php
/**
 * Plugin Name: Kliqbaits
 * Plugin URI: https://kliqbaits.falsewinger.com
 * Description: Adds the Kliqbaits analytics tracker to every public page. Signed-in editors are not counted.
 * Version: 1.0.0
 * Requires at least: 5.0
 * Requires PHP: 7.0
 * Author: Sripad Kilikar
 */
defined( 'ABSPATH' ) || exit;

const KLIQBAITS_OPTION = 'kliqbaits_site';

function kliqbaits_clean( $value ) {
	return preg_match( '/^[a-zA-Z0-9_-]{6,80}$/', (string) $value ) ? (string) $value : '';
}
function kliqbaits_site() {
	return kliqbaits_clean( get_option( KLIQBAITS_OPTION, 'site_sportzine' ) );
}

add_action( 'wp_head', function () {
	// The people who write the site would otherwise be its most frequent visitors.
	if ( ! kliqbaits_site() || is_preview() || is_customize_preview() || current_user_can( 'edit_posts' ) ) {
		return;
	}
	printf(
		'<script nowprocket defer data-cfasync="false" src="https://kliqbaits.falsewinger.com/k.js" data-site="%s"></script>' . "\n",
		esc_attr( kliqbaits_site() )
	);
}, 20 );

add_action( 'admin_init', function () {
	register_setting( 'kliqbaits', KLIQBAITS_OPTION, array( 'type' => 'string', 'sanitize_callback' => 'kliqbaits_clean' ) );
} );
add_action( 'admin_menu', function () {
	add_options_page( 'Kliqbaits', 'Kliqbaits', 'manage_options', 'kliqbaits', function () {
		?>
		<div class="wrap">
			<h1>Kliqbaits</h1>
			<form method="post" action="options.php">
				<?php settings_fields( 'kliqbaits' ); ?>
				<table class="form-table" role="presentation"><tr>
					<th scope="row"><label for="kliqbaits_site">Site ID</label></th>
					<td><input id="kliqbaits_site" class="regular-text" name="<?php echo esc_attr( KLIQBAITS_OPTION ); ?>" value="<?php echo esc_attr( kliqbaits_site() ); ?>">
					<p class="description">Leave it empty to stop tracking.</p></td>
				</tr></table>
				<?php submit_button(); ?>
			</form>
			<p><a href="https://kliqbaits.falsewinger.com" target="_blank" rel="noopener">Open your analytics</a></p>
		</div>
		<?php
	} );
} );
register_uninstall_hook( __FILE__, 'kliqbaits_uninstall' );
function kliqbaits_uninstall() {
	delete_option( KLIQBAITS_OPTION );
}
